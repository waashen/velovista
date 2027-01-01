import * as THREE from 'three';
import {
  DEM_LAT_OFFSETS,
  REAL_TERRAIN_TRACKS,
  type RealTerrainTrackId,
} from '../../data/realTerrainData';
import type { ScenicTheme } from '../../types/ride';

/**
 * Lateral offsets (in meters outside the road edge) for each side of the
 * sculpted roadside terrain ribbon. `-0.35` tucks cleanly under the road lip.
 */
export const TERRAIN_LAT_OFFSETS = [
  -0.35, 0, 1.5, 4.0, 8.5, 16, 28, 45, 70, 105, 150,
] as const;

export const TERRAIN_COLS_PER_SIDE = TERRAIN_LAT_OFFSETS.length;
export const COASTAL_WATER_Y = -12.5;

// ---------------------------------------------------------------------------
// Fast deterministic 2D gradient / FBM / ridged multifractal noise
// ---------------------------------------------------------------------------

function hash2(ix: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function gradDot(ix: number, iz: number, dx: number, dz: number): number {
  const ang = hash2(ix, iz) * Math.PI * 2;
  return Math.cos(ang) * dx + Math.sin(ang) * dz;
}

/** Deterministic smooth 2D gradient noise in roughly [-1, 1]. */
export function noise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fade(fx);
  const v = fade(fz);

  const n00 = gradDot(ix, iz, fx, fz);
  const n10 = gradDot(ix + 1, iz, fx - 1, fz);
  const n01 = gradDot(ix, iz + 1, fx, fz - 1);
  const n11 = gradDot(ix + 1, iz + 1, fx - 1, fz - 1);

  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return (nx0 + (nx1 - nx0) * v) * 1.41;
}

/** Multi-octave fractional Brownian motion (FBM) in roughly [-1, 1]. */
export function fbm2D(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise2D(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return norm > 0 ? sum / norm : 0;
}

/** Sharp ridged multifractal noise in [0, 1] for alpine peaks & coastal cliffs. */
export function ridged2D(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise2D(x * freq, z * freq));
    sum += n * n * amp;
    norm += amp;
    amp *= 0.48;
    freq *= 2.12;
  }
  return norm > 0 ? sum / norm : 0;
}

// ---------------------------------------------------------------------------
// Biome terrain heightfield & slope/altitude color splatting
// ---------------------------------------------------------------------------

function sampleDemStationLatM(
  offsetsDm: readonly number[],
  stationIdx: number,
  sideBase: number,
  latM: number,
): number {
  const stride = DEM_LAT_OFFSETS.length * 2;
  const rowBase = stationIdx * stride + sideBase;

  const firstLat = DEM_LAT_OFFSETS[0];
  if (latM <= firstLat) {
    const t = smoothstep(0, 1, (latM - 0.6) / (firstLat - 0.6));
    const vFirst = offsetsDm[rowBase] * 0.1;
    return -0.04 + (vFirst + 0.04) * t;
  }

  for (let c = 1; c < DEM_LAT_OFFSETS.length; c++) {
    const l1 = DEM_LAT_OFFSETS[c];
    if (latM <= l1) {
      const l0 = DEM_LAT_OFFSETS[c - 1];
      const t = (latM - l0) / Math.max(1e-6, l1 - l0);
      const v0 = offsetsDm[rowBase + c - 1] * 0.1;
      const v1 = offsetsDm[rowBase + c] * 0.1;
      return v0 + (v1 - v0) * t;
    }
  }

  return offsetsDm[rowBase + DEM_LAT_OFFSETS.length - 1] * 0.1;
}

function sampleBakedDemOffsetY(
  canonS: number,
  latM: number,
  side: 'left' | 'right',
  trackId: RealTerrainTrackId,
): number {
  const track = REAL_TERRAIN_TRACKS[trackId];
  const stFloat = Math.max(0, Math.min(track.stationCount - 1, canonS / track.stepM));
  const i0 = Math.floor(stFloat);
  const i1 = Math.min(track.stationCount - 1, i0 + 1);
  const ft = stFloat - i0;
  const sideBase = side === 'left' ? 0 : DEM_LAT_OFFSETS.length;

  const v0 = sampleDemStationLatM(track.offsetsDm, i0, sideBase, latM);
  const v1 = sampleDemStationLatM(track.offsetsDm, i1, sideBase, latM);
  return v0 + (v1 - v0) * ft;
}

/**
 * Computes vertical terrain displacement relative to the road elevation at
 * (`worldX`, `worldZ`) and distance `latM` outside the road edge.
 * When `terrainId` is provided, blends smoothly from the road shoulder into
 * the pre-baked real-world corridor DEM heightfield with subtle micro-detail.
 */
export function sampleTerrainOffsetY(
  worldX: number,
  worldZ: number,
  latM: number,
  side: 'left' | 'right',
  theme: ScenicTheme,
  terrainId?: RealTerrainTrackId,
): number {
  if (latM <= 0) {
    return -0.04 - Math.abs(latM) * 0.06;
  }

  if (terrainId && terrainId in REAL_TERRAIN_TRACKS) {
    const demY = sampleBakedDemOffsetY(worldZ, latM, side, terrainId);
    const microMask = smoothstep(1.5, 18, latM);
    let micro = 0;
    if (theme === 'alpine') {
      micro =
        (fbm2D(worldX * 0.032, worldZ * 0.032, 3) * 1.4 +
          (ridged2D(worldX * 0.025 + 4.3, worldZ * 0.025 - 2.1, 3) - 0.45) * 2.2) *
        microMask;
    } else if (theme === 'coastal') {
      micro = fbm2D(worldX * 0.038 + 3.1, worldZ * 0.038, 3) * 1.1 * microMask;
      if (side === 'left') {
        return Math.max(-21, demY + micro);
      }
    } else {
      micro = fbm2D(worldX * 0.034 - 1.9, worldZ * 0.034 + 3.4, 3) * 1.0 * microMask;
    }
    return demY + micro;
  }

  const nearBlend = smoothstep(0, 1, (latM - 0.6) / 7.5);
  const farRise = smoothstep(0, 1, (latM - 10) / 85);

  if (theme === 'alpine') {
    const asym = Math.sin(worldZ * 0.014) * 0.35 + 1.0;
    const sideFactor = side === 'left' ? asym : 2.0 - asym;
    const pastureRoll = fbm2D(worldX * 0.022, worldZ * 0.022, 3) * 3.8;
    const ridge = ridged2D(worldX * 0.011 + 4.3, worldZ * 0.011 - 2.1, 4);
    const valleyWall = (14 + ridge * 46) * (0.65 + sideFactor * 0.25);
    return -0.04 + nearBlend * (1.2 + pastureRoll) + farRise * valleyWall;
  }

  if (theme === 'coastal') {
    if (side === 'left') {
      // Big Sur ocean bluff dropping down rocky ledges toward the Pacific
      const cliffEdge = smoothstep(0, 1, (latM - 2.2) / 14);
      const deepDrop = smoothstep(0, 1, (latM - 12) / 48);
      const ledgeNoise = fbm2D(worldX * 0.045, worldZ * 0.032, 3) * 2.8;
      const headland = Math.max(0, ridged2D(worldX * 0.018 + 11.2, worldZ * 0.016, 3) - 0.55) * 14;
      const seaStack =
        latM > 52 && latM < 115
          ? Math.max(0, ridged2D(worldX * 0.035, worldZ * 0.028 + 7.4, 2) - 0.68) * 19
          : 0;
      const drop =
        -0.04 +
        nearBlend * 0.35 -
        cliffEdge * 5.8 -
        deepDrop * 13.5 +
        cliffEdge * (ledgeNoise + headland) +
        seaStack;
      return Math.max(-21, Math.min(4.5, drop));
    }

    // Santa Lucia inland coastal hills rising above Highway 1
    const chaparral = fbm2D(worldX * 0.026 + 3.1, worldZ * 0.024, 3) * 4.5;
    const ridge = ridged2D(worldX * 0.014 - 5.2, worldZ * 0.012 + 1.7, 4);
    return -0.04 + nearBlend * (2.6 + chaparral) + farRise * (14 + ridge * 38);
  }

  // Kyoto Arashiyama softly undulating cedar hills & mossy banks
  const softHollow = fbm2D(worldX * 0.024 - 1.9, worldZ * 0.021 + 3.4, 3) * 3.6;
  const hillRidge = ridged2D(worldX * 0.013 + 8.7, worldZ * 0.013, 3);
  const sideBias = side === 'right' ? 1.12 : 0.92;
  return -0.04 + nearBlend * (1.8 + softHollow) + farRise * (8 + hillRidge * 28) * sideBias;
}

const C_TMP_A = new THREE.Color();
const C_TMP_B = new THREE.Color();
const C_TMP_C = new THREE.Color();
const C_TMP_D = new THREE.Color();

function applyBakedTerrainLighting(
  out: THREE.Color,
  n: number,
  slope: number,
  offsetY: number,
): void {
  // Zero-runtime-cost baked crevice ambient occlusion + subtle warm ridge bounce
  const ao = 0.88 + 0.12 * smoothstep(0.15, 0.75, n * (1 - slope * 0.35));
  out.multiplyScalar(ao);
  if (offsetY > 6) {
    C_TMP_D.setHex(0xfff3dc);
    out.lerp(C_TMP_D, smoothstep(6, 36, offsetY) * 0.08);
  }
}

export function sampleTerrainLandcover(
  canonS: number,
  latM: number,
  side: 'left' | 'right',
  terrainId?: RealTerrainTrackId,
): number {
  if (!terrainId || !(terrainId in REAL_TERRAIN_TRACKS) || latM < 6) {
    return 0;
  }
  const track = REAL_TERRAIN_TRACKS[terrainId];
  const stIdx = Math.max(
    0,
    Math.min(track.stationCount - 1, Math.round(canonS / track.stepM)),
  );
  let bestC = 0;
  let bestDist = Infinity;
  for (let c = 0; c < DEM_LAT_OFFSETS.length; c++) {
    const d = Math.abs(DEM_LAT_OFFSETS[c] - latM);
    if (d < bestDist) {
      bestDist = d;
      bestC = c;
    }
  }
  const stride = DEM_LAT_OFFSETS.length * 2;
  const sideBase = side === 'left' ? 0 : DEM_LAT_OFFSETS.length;
  return track.landcover[stIdx * stride + sideBase + bestC] ?? 0;
}

/**
 * Deterministic biome color splatting based on road shoulder proximity, local
 * terrain slope, relative altitude, multi-scale FBM micro-variation, and
 * optional baked landcover code (0=meadow, 1=water, 2=bare_rock, 3=forest).
 */
export function sampleTerrainColor(
  offsetY: number,
  slope: number,
  latM: number,
  worldX: number,
  worldZ: number,
  theme: ScenicTheme,
  out: THREE.Color,
  landcover = 0,
): void {
  const n = fbm2D(worldX * 0.055, worldZ * 0.055, 2) * 0.5 + 0.5;
  const n2 = fbm2D(worldX * 0.13 + 7.1, worldZ * 0.13 - 3.9, 2) * 0.5 + 0.5;
  const shoulderBlend = 1 - smoothstep(0.0, 2.2, latM);

  if (theme === 'alpine') {
    // Grass / alpine meadow base calibrated from Google Maps (mottled olive/moss alpine grass)
    C_TMP_A.setHex(0x4a5e39);
    C_TMP_B.setHex(0x637546);
    out.copy(C_TMP_A).lerp(C_TMP_B, n);
    C_TMP_C.setHex(0x6c764d);
    out.lerp(C_TMP_C, smoothstep(0.62, 0.94, n2) * 0.3);

    // Compacted alpine gravel shoulder
    C_TMP_C.setHex(0x706c64);
    out.lerp(C_TMP_C, shoulderBlend * 0.85);

    // Exposed Swiss cool silver-grey granite rock & scree
    const rockFactor = Math.max(
      smoothstep(0.36, 0.72, slope),
      landcover === 2 ? 0.88 : 0,
    );
    C_TMP_C.setHex(0x6d6e69);
    C_TMP_D.setHex(0x9a9c97);
    C_TMP_C.lerp(C_TMP_D, n * 0.6 + n2 * 0.4);
    out.lerp(C_TMP_C, rockFactor);

    if (landcover === 1) {
      C_TMP_D.setHex(0x364244);
      out.lerp(C_TMP_D, 0.78);
    }

    // High alpine snowfields on upper gentler ridges
    const snowAlt = smoothstep(24, 38, offsetY + (n - 0.5) * 6 + (n2 - 0.5) * 3);
    const snowSlope = 1 - smoothstep(0.55, 0.82, slope);
    C_TMP_D.setHex(0xe8ecee);
    out.lerp(C_TMP_D, snowAlt * snowSlope * (landcover === 1 ? 0 : 1));
    applyBakedTerrainLighting(out, n, slope, offsetY);
    return;
  }

  if (theme === 'coastal') {
    // Golden-tan Big Sur chaparral & olive-sage scrub calibrated from Google Maps
    C_TMP_A.setHex(0x9c875c);
    C_TMP_B.setHex(0x5e6443);
    out.copy(C_TMP_A).lerp(C_TMP_B, n);
    C_TMP_D.setHex(0xb29d6e);
    out.lerp(C_TMP_D, smoothstep(0.56, 0.9, n) * 0.55);
    C_TMP_C.setHex(0x9a7d56);
    out.lerp(C_TMP_C, smoothstep(0.66, 0.96, n2) * 0.24);

    // Sandy highway shoulder
    C_TMP_C.setHex(0x8f7e62);
    out.lerp(C_TMP_C, shoulderBlend * 0.88);

    // Dark charcoal/warm-grey Big Sur cliff rock
    const rockFactor = Math.max(
      smoothstep(0.34, 0.7, slope),
      landcover === 2 ? 0.86 : 0,
    );
    C_TMP_C.setHex(0x58554e);
    C_TMP_D.setHex(0x8a7560);
    C_TMP_C.lerp(C_TMP_D, n * 0.6 + n2 * 0.4);
    out.lerp(C_TMP_C, rockFactor);

    // Wet dark basalt near tidal zone / ocean basin
    const wetFactor = Math.max(
      1 - smoothstep(-13.0, -8.5, offsetY),
      landcover === 1 ? 0.85 : 0,
    );
    C_TMP_D.setHex(0x2f3136);
    out.lerp(C_TMP_D, wetFactor * 0.85);
    applyBakedTerrainLighting(out, n, slope, offsetY);
    return;
  }

  // Kyoto mossy emerald forest floor & damp earth shoulder
  C_TMP_A.setHex(0x263b20);
  C_TMP_B.setHex(0x3a5430);
  out.copy(C_TMP_A).lerp(C_TMP_B, n);
  C_TMP_D.setHex(0x4e6533);
  out.lerp(C_TMP_D, smoothstep(0.6, 0.95, n2) * 0.3);

  C_TMP_C.setHex(0x46523d);
  out.lerp(C_TMP_C, shoulderBlend * 0.82);

  // Mossy slate on steeper hillside cuts
  const rockFactor = Math.max(
    smoothstep(0.38, 0.74, slope),
    landcover === 2 ? 0.85 : 0,
  );
  C_TMP_C.setHex(0x45504c);
  C_TMP_D.setHex(0x5e6a64);
  C_TMP_C.lerp(C_TMP_D, n * 0.65 + n2 * 0.35);
  out.lerp(C_TMP_C, rockFactor);

  if (landcover === 1) {
    C_TMP_D.setHex(0x283834);
    out.lerp(C_TMP_D, 0.78);
  }
  applyBakedTerrainLighting(out, n, slope, offsetY);
}

// ---------------------------------------------------------------------------
// Seamless modulo-wrapped periodic noise & Worley cellular noise
// ---------------------------------------------------------------------------

function hash2Seed(ix: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function wrapMod(i: number, period: number): number {
  const m = i % period;
  return m < 0 ? m + period : m;
}

function periodicGradDot(ix: number, iz: number, dx: number, dz: number, seed: number): number {
  const ang = hash2Seed(ix, iz, seed) * Math.PI * 2;
  return Math.cos(ang) * dx + Math.sin(ang) * dz;
}

/** Seamless modulo-wrapped 2D gradient noise on `[0, 1]^2` with period `(px, py)`. */
function periodicNoise2D(u: number, v: number, px: number, py: number, seed = 1): number {
  const x = u * px;
  const y = v * py;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const wx = fade(fx);
  const wy = fade(fy);

  const ix0 = wrapMod(ix, px);
  const ix1 = wrapMod(ix + 1, px);
  const iy0 = wrapMod(iy, py);
  const iy1 = wrapMod(iy + 1, py);

  const n00 = periodicGradDot(ix0, iy0, fx, fy, seed);
  const n10 = periodicGradDot(ix1, iy0, fx - 1, fy, seed);
  const n01 = periodicGradDot(ix0, iy1, fx, fy - 1, seed);
  const n11 = periodicGradDot(ix1, iy1, fx - 1, fy - 1, seed);

  const nx0 = n00 + (n10 - n00) * wx;
  const nx1 = n01 + (n11 - n01) * wx;
  return (nx0 + (nx1 - nx0) * wy) * 1.41;
}

/** Seamless multi-octave FBM noise on `[0, 1]^2` in roughly `[-1, 1]`. */
function periodicFbm2D(
  u: number,
  v: number,
  basePeriod: number,
  octaves = 4,
  seed = 1,
): number {
  let sum = 0;
  let amp = 0.5;
  let period = basePeriod;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += periodicNoise2D(u, v, period, period, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

/** Seamless Worley cellular noise on `[0, 1]^2` for pebbles, cracks & moss cushions. */
function periodicWorley2D(
  u: number,
  v: number,
  cells: number,
  seed = 1,
): { f1: number; f2: number; cellHash: number } {
  const x = u * cells;
  const y = v * cells;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;

  let f1 = 9;
  let f2 = 9;
  let cellHash = 0;

  for (let oy = -1; oy <= 1; oy++) {
    const cy = wrapMod(iy + oy, cells);
    for (let ox = -1; ox <= 1; ox++) {
      const cx = wrapMod(ix + ox, cells);
      const px = ox + 0.14 + hash2Seed(cx, cy, seed) * 0.72 - fx;
      const py = oy + 0.14 + hash2Seed(cx, cy, seed + 17) * 0.72 - fy;
      const d = Math.hypot(px, py);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        cellHash = hash2Seed(cx, cy, seed + 53);
      } else if (d < f2) {
        f2 = d;
      }
    }
  }

  return { f1, f2, cellHash };
}

// ---------------------------------------------------------------------------
// Tileable procedural DataTextures (zero DOM/canvas dependencies)
// ---------------------------------------------------------------------------

export interface TerrainDetailTextures {
  map: THREE.DataTexture;
  bumpMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/**
 * Generates seamless tileable `size × size` (default `256 × 256`) theme-tuned RGBA
 * terrain detail `map` (high-value neutral-biased grain to multiply with vertex biome
 * splats), multi-scale `bumpMap`, and physically varied `roughnessMap`.
 */
export function createTerrainDetailTexture(
  theme: ScenicTheme = 'alpine',
  size = 256,
): TerrainDetailTextures {
  const mapData = new Uint8Array(size * size * 4);
  const bumpData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);
  const seedBase = theme === 'alpine' ? 101 : theme === 'coastal' ? 211 : 307;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = periodicFbm2D(u, v, 4, 4, seedBase) * 0.5 + 0.5;
      const mid = periodicFbm2D(u, v, 10, 3, seedBase + 19) * 0.5 + 0.5;
      const micro = hash2Seed(x, y, seedBase + 73);
      const worleyFine = periodicWorley2D(u, v, 24, seedBase + 41);
      const worleyMacro = periodicWorley2D(u, v, 9, seedBase + 67);
      const crack = 1 - smoothstep(0.03, 0.14, worleyMacro.f2 - worleyMacro.f1);
      const pebble = Math.max(0, 1 - worleyFine.f1 * 1.65);

      let r = 232;
      let g = 234;
      let b = 230;
      let rough = 0.88;
      let bump = 0.5;

      if (theme === 'alpine') {
        // Organic meadow turf mottling + directional grass-blade streaks + granite grit
        const blade =
          periodicNoise2D(u, v, 28, 72, seedBase + 89) * 0.5 + 0.5;
        const grit = Math.max(0, 1 - worleyFine.f1 * 2.1);
        const lumBase = 196 + macro * 26 + mid * 18 + blade * 10 + (micro - 0.5) * 14;
        r = lumBase + (worleyMacro.cellHash - 0.5) * 10;
        g = lumBase + 4 + (blade - 0.5) * 8;
        b = lumBase - 4;

        // Subtle warm soil/wildflower flecks & granite grit specks
        if (grit > 0.58 && worleyFine.cellHash > 0.62) {
          r += 14;
          g += 12;
          b += 14;
        } else if (mid < 0.34 && macro < 0.48) {
          r += 6;
          g -= 8;
          b -= 14;
        }

        bump = macro * 0.45 + (pebble * 0.7 + crack * 0.3) * 0.35 + (blade * 0.6 + micro * 0.4) * 0.2;
        rough = 0.78 + (1 - macro) * 0.1 + grit * 0.08 + (micro - 0.5) * 0.04;
      } else if (theme === 'coastal') {
        // Dry golden grass stalks + wind-swept sand grain + sandstone strata cracks
        const windRipple =
          periodicNoise2D(u, v, 6, 36, seedBase + 83) * 0.5 + 0.5;
        const stalk =
          periodicNoise2D(u, v, 44, 18, seedBase + 97) * 0.5 + 0.5;
        const lumBase = 194 + macro * 24 + windRipple * 18 + stalk * 12 + (micro - 0.5) * 12;
        r = lumBase + 8 + (worleyMacro.cellHash - 0.5) * 12;
        g = lumBase + 2;
        b = lumBase - 12;

        // Sandstone strata cracks darken slightly & sharpen relief
        if (crack > 0.25) {
          const cf = crack * 0.24;
          r *= 1 - cf;
          g *= 1 - cf * 1.05;
          b *= 1 - cf * 1.1;
        }
        // Brighter coastal cobbles
        if (pebble > 0.62 && worleyFine.cellHash > 0.58) {
          r += 16;
          g += 12;
          b += 6;
        }

        bump =
          (macro * 0.65 + windRipple * 0.35) * 0.45 +
          (pebble * 0.55 + crack * 0.45) * 0.35 +
          (stalk * 0.55 + micro * 0.45) * 0.2;
        rough = 0.72 + macro * 0.14 + (1 - pebble) * 0.06 + crack * 0.05;
      } else {
        // Kyoto: lush Worley moss pads + fallen bamboo-leaf streaks + damp loam crevices
        const mossPad = Math.max(0, 1 - worleyMacro.f1 * 1.35);
        const leafStreak =
          periodicNoise2D(u + macro * 0.08, v - mid * 0.06, 32, 8, seedBase + 107) * 0.5 + 0.5;
        const lumBase = 186 + macro * 28 + mossPad * 24 + (micro - 0.5) * 14;
        r = lumBase - 6;
        g = lumBase + 8 + mossPad * 6;
        b = lumBase - 8;

        // Warm tan fallen bamboo leaves scattered across mossy floor
        if (leafStreak > 0.76 && mid > 0.46) {
          r += 24;
          g += 14;
          b -= 6;
        }
        // Damp dark forest loam crevices
        if (crack > 0.3) {
          const cf = crack * 0.26;
          r *= 1 - cf;
          g *= 1 - cf;
          b *= 1 - cf * 0.9;
        }

        bump =
          macro * 0.45 +
          (mossPad * 0.6 + crack * 0.4) * 0.35 +
          (leafStreak * 0.5 + micro * 0.5) * 0.2;
        // Slightly glossier damp crevices, matte moss crowns
        rough = 0.68 + mossPad * 0.18 + macro * 0.08 + (micro - 0.5) * 0.04;
      }

      const idx = (y * size + x) * 4;
      mapData[idx] = clampByte(r);
      mapData[idx + 1] = clampByte(g);
      mapData[idx + 2] = clampByte(b);
      mapData[idx + 3] = 255;

      const bByte = clampByte(bump * 255);
      bumpData[idx] = bByte;
      bumpData[idx + 1] = bByte;
      bumpData[idx + 2] = bByte;
      bumpData[idx + 3] = 255;

      const rByte = clampByte(Math.max(0.65, Math.min(0.98, rough)) * 255);
      roughData[idx] = rByte;
      roughData[idx + 1] = rByte;
      roughData[idx + 2] = rByte;
      roughData[idx + 3] = 255;
    }
  }

  const configureTex = (data: Uint8Array, srgb: boolean): THREE.DataTexture => {
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 4;
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: configureTex(mapData, true),
    bumpMap: configureTex(bumpData, false),
    roughnessMap: configureTex(roughData, false),
  };
}

const ROCK_PBR_CACHE = new Map<ScenicTheme, RockPbrTextures>();

export interface RockPbrTextures {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

/**
 * Generates and caches seamless 256×256 procedural PBR textures (albedo, tangent-space
 * normalMap, roughnessMap) for 3D boulders and rock outcrops matching each route's geology:
 * - `alpine`: fractured Swiss cool grey granite with dark mica crevices & lichen flecks
 * - `coastal`: warm layered Big Sur sandstone/basalt with strata cracks
 * - `kyoto`: damp mossy Kyoto river slate with cleavage seams & moss patches
 * Pure zero-DOM `DataTexture` implementation (Node/Vitest safe).
 */
export function getRockPbrTextures(theme: ScenicTheme): RockPbrTextures {
  const cached = ROCK_PBR_CACHE.get(theme);
  if (cached) return cached;

  const size = 256;
  const height = new Float32Array(size * size);
  const mapData = new Uint8Array(size * size * 4);
  const normData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);
  const seedBase = theme === 'alpine' ? 311 : theme === 'coastal' ? 547 : 787;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const wBig = periodicWorley2D(u, v, 5, seedBase + 13);
      const wFine = periodicWorley2D(u, v, 14, seedBase + 31);
      const fbm1 = periodicNoise2D(u, v, 8, 8, seedBase + 47) * 0.5 + 0.5;
      const fbm2 = periodicNoise2D(u, v, 24, 24, seedBase + 61) * 0.5 + 0.5;
      const grain = periodicNoise2D(u, v, 56, 56, seedBase + 89) * 0.5 + 0.5;
      const crack = Math.max(0, 1 - (wBig.f2 - wBig.f1) * 7.5);
      const fineCrack = Math.max(0, 1 - (wFine.f2 - wFine.f1) * 9.0);

      let r = 128;
      let g = 128;
      let b = 128;
      let h = 0.5;
      let rough = 0.9;

      if (theme === 'alpine') {
        // Fractured Swiss cool silver-grey granite + dark mica + pale lichen
        const base = 118 + fbm1 * 34 + (wBig.cellHash - 0.5) * 28 + (grain - 0.5) * 22;
        r = base - 2;
        g = base;
        b = base + 4;
        if (crack > 0.15 || fineCrack > 0.35) {
          const cf = Math.max(crack * 0.42, fineCrack * 0.25);
          r *= 1 - cf;
          g *= 1 - cf;
          b *= 1 - cf;
        }
        // Subtle green-gold alpine crustose lichen flecks
        if (fbm2 > 0.78 && grain > 0.55) {
          r += 8;
          g += 16;
          b -= 10;
        }
        h = 0.55 + (1 - wBig.f1) * 0.28 + fbm2 * 0.14 + grain * 0.08 - crack * 0.42 - fineCrack * 0.18;
        rough = 0.82 + (1 - fbm2) * 0.1 + crack * 0.06;
      } else if (theme === 'coastal') {
        // Warm layered Big Sur sandstone/basalt with horizontal strata lines
        const strata = periodicNoise2D(u * 0.5, v * 1.0 + fbm1 * 0.12, 4, 22, seedBase + 101) * 0.5 + 0.5;
        const base = 104 + strata * 36 + fbm1 * 22 + (grain - 0.5) * 18;
        r = base + 12 + (wBig.cellHash - 0.5) * 18;
        g = base + 2;
        b = base - 12;
        if (crack > 0.18) {
          const cf = crack * 0.38;
          r *= 1 - cf;
          g *= 1 - cf * 1.04;
          b *= 1 - cf * 1.08;
        }
        h = 0.5 + strata * 0.26 + fbm2 * 0.16 + grain * 0.08 - crack * 0.35;
        rough = 0.8 + (1 - strata) * 0.12 + crack * 0.06;
      } else {
        // Damp mossy Kyoto river slate
        const cleavage = periodicNoise2D(u + fbm1 * 0.08, v, 20, 6, seedBase + 113) * 0.5 + 0.5;
        const base = 76 + cleavage * 20 + fbm1 * 18 + (grain - 0.5) * 14;
        r = base - 3;
        g = base + 4;
        b = base + 1;
        if (crack > 0.16) {
          const cf = crack * 0.34;
          r *= 1 - cf;
          g *= 1 - cf;
          b *= 1 - cf;
        }
        // Soft emerald moss patches on upper crevices
        if (fbm1 > 0.62 && fbm2 > 0.48) {
          const mf = Math.min(1, (fbm1 - 0.62) * 3.0);
          r = r * (1 - mf) + 56 * mf;
          g = g * (1 - mf) + 92 * mf;
          b = b * (1 - mf) + 48 * mf;
          rough = 0.92;
        } else {
          rough = 0.72 + (1 - cleavage) * 0.16 + crack * 0.06;
        }
        h = 0.52 + cleavage * 0.2 + (1 - wFine.f1) * 0.16 + grain * 0.08 - crack * 0.3;
      }

      const idx = y * size + x;
      height[idx] = Math.max(0, Math.min(1, h));
      const p = idx * 4;
      mapData[p] = clampByte(r);
      mapData[p + 1] = clampByte(g);
      mapData[p + 2] = clampByte(b);
      mapData[p + 3] = 255;

      const rByte = clampByte(Math.max(0.65, Math.min(0.98, rough)) * 255);
      roughData[p] = rByte;
      roughData[p + 1] = rByte;
      roughData[p + 2] = rByte;
      roughData[p + 3] = 255;
    }
  }

  const slopeStrength = theme === 'alpine' ? 3.2 : theme === 'coastal' ? 2.8 : 2.5;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (height[y * size + xp] - height[y * size + xm]) * slopeStrength;
      const dy = (height[yp * size + x] - height[ym * size + x]) * slopeStrength;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const p = (y * size + x) * 4;
      normData[p] = clampByte(((-dx * invLen) * 0.5 + 0.5) * 255);
      normData[p + 1] = clampByte(((-dy * invLen) * 0.5 + 0.5) * 255);
      normData[p + 2] = clampByte((invLen * 0.5 + 0.5) * 255);
      normData[p + 3] = 255;
    }
  }

  const configureTex = (data: Uint8Array, srgb: boolean): THREE.DataTexture => {
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 4;
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.userData.shared = true;
    tex.needsUpdate = true;
    return tex;
  };

  const result: RockPbrTextures = {
    map: configureTex(mapData, true),
    normalMap: configureTex(normData, false),
    roughnessMap: configureTex(roughData, false),
  };
  ROCK_PBR_CACHE.set(theme, result);
  return result;
}

const TERRAIN_DETAIL_CACHE = new Map<ScenicTheme, TerrainDetailTextures>();

/**
 * Returns a cached shared `TerrainDetailTextures` set for `theme` so world
 * switches reuse GPU textures instantaneously without regenerating pixels.
 * Marks all textures `userData.shared = true` so scene disposal keeps them intact.
 */
export function getTerrainDetailTexture(theme: ScenicTheme): TerrainDetailTextures {
  const existing = TERRAIN_DETAIL_CACHE.get(theme);
  if (existing) return existing;
  const built = createTerrainDetailTexture(theme, 256);
  built.map.userData = { ...built.map.userData, shared: true };
  built.bumpMap.userData = { ...built.bumpMap.userData, shared: true };
  built.roughnessMap.userData = { ...built.roughnessMap.userData, shared: true };
  TERRAIN_DETAIL_CACHE.set(theme, built);
  return built;
}

/**
 * Patches a `MeshStandardMaterial` with multi-scale irrational-angle UV sampling
 * across `map`, `roughnessMap`, and `bumpMap`. When `enableDistanceLod` is true,
 * fades high-frequency albedo over `nearDistM..farDistM` and bump relief over
 * `(nearDistM - 10)..(farDistM - 10)` using frustum-aligned planar view depth.
 */
export function applyTerrainAntiTilingShader(
  mat: THREE.MeshStandardMaterial,
  enableDistanceLod = true,
  nearDistM = 55,
  farDistM = 115,
): void {
  const safeNear = Math.max(12, nearDistM);
  const safeFar = Math.max(safeNear + 8, farDistM);
  const bumpNear = Math.max(12, safeNear - 10);
  const bumpFar = Math.max(24, safeFar - 10);
  const nearLit = safeNear.toFixed(1);
  const farLit = safeFar.toFixed(1);
  const bumpNearLit = bumpNear.toFixed(1);
  const bumpFarLit = bumpFar.toFixed(1);

  mat.customProgramCacheKey = () =>
    enableDistanceLod
      ? `velovista-terrain-antitile-lod-v3-${nearLit}-${farLit}`
      : 'velovista-terrain-antitile-full-v2';
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      enableDistanceLod
        ? `#ifdef USE_MAP
	float tvFwd = abs( vViewPosition.z );
	float tvDist = tvFwd + max( 0.0, length( vViewPosition.xy ) - ( tvFwd * 1.15 + 28.0 ) );
	vec2 tvB = mat2( 0.7986355, -0.6018150, 0.6018150, 0.7986355 ) * vMapUv * 0.371 + vec2( 1.73, 4.19 );
	vec2 tvC = mat2( -0.5299193, -0.8480481, 0.8480481, -0.5299193 ) * vMapUv * 0.137 + vec2( 3.11, 0.87 );
	vec4 tapB = texture2D( map, tvB );
	vec4 tapC = texture2D( map, tvC );
	vec4 sampledDiffuseColor = tapB;
	if ( tvDist < ${farLit} ) {
		vec4 tapA = texture2D( map, vMapUv );
		float blendW = clamp( 0.30 + 0.38 * tapC.g, 0.18, 0.70 );
		float nearFade = 1.0 - smoothstep( ${nearLit}, ${farLit}, tvDist );
		sampledDiffuseColor = mix( tapB, mix( tapA, tapB, blendW ), nearFade );
	}
	sampledDiffuseColor.rgb *= mix( 0.86, 1.12, tapC.r );
	diffuseColor *= sampledDiffuseColor;
#endif`
        : `#ifdef USE_MAP
	vec2 tvA = vMapUv;
	vec2 tvB = mat2( 0.7986355, -0.6018150, 0.6018150, 0.7986355 ) * vMapUv * 0.371 + vec2( 1.73, 4.19 );
	vec2 tvC = mat2( -0.5299193, -0.8480481, 0.8480481, -0.5299193 ) * vMapUv * 0.137 + vec2( 3.11, 0.87 );
	vec4 tapA = texture2D( map, tvA );
	vec4 tapB = texture2D( map, tvB );
	vec4 tapC = texture2D( map, tvC );
	float blendW = clamp( 0.30 + 0.38 * tapC.g, 0.18, 0.70 );
	vec4 sampledDiffuseColor = mix( tapA, tapB, blendW );
	sampledDiffuseColor.rgb *= mix( 0.86, 1.12, tapC.r );
	diffuseColor *= sampledDiffuseColor;
#endif`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
	vec2 rvB = mat2( 0.7986355, -0.6018150, 0.6018150, 0.7986355 ) * vRoughnessMapUv * 0.371 + vec2( 1.73, 4.19 );
	vec4 rTapA = texture2D( roughnessMap, vRoughnessMapUv );
	vec4 rTapB = texture2D( roughnessMap, rvB );
	vec4 texelRoughness = mix( rTapA, rTapB, 0.36 );
	roughnessFactor *= texelRoughness.g;
#endif`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <bumpmap_pars_fragment>',
      enableDistanceLod
        ? `#ifdef USE_BUMPMAP
	uniform sampler2D bumpMap;
	uniform float bumpScale;

	float sampleMultiBump( vec2 uv ) {
		vec2 bvB = mat2( 0.7986355, -0.6018150, 0.6018150, 0.7986355 ) * uv * 0.371 + vec2( 1.73, 4.19 );
		return texture2D( bumpMap, uv ).x * 0.68 + texture2D( bumpMap, bvB ).x * 0.32;
	}

	vec2 dHdxy_fwd() {
		float tvFwdB = abs( vViewPosition.z );
		float tvDistB = tvFwdB + max( 0.0, length( vViewPosition.xy ) - ( tvFwdB * 1.15 + 28.0 ) );
		float bumpFade = 1.0 - smoothstep( ${bumpNearLit}, ${bumpFarLit}, tvDistB );
		if ( bumpFade <= 0.001 ) return vec2( 0.0 );
		vec2 dSTdx = dFdx( vBumpMapUv );
		vec2 dSTdy = dFdy( vBumpMapUv );
		float effScale = bumpScale * bumpFade;
		float Hll = effScale * sampleMultiBump( vBumpMapUv );
		float dBx = effScale * sampleMultiBump( vBumpMapUv + dSTdx ) - Hll;
		float dBy = effScale * sampleMultiBump( vBumpMapUv + dSTdy ) - Hll;
		return vec2( dBx, dBy );
	}

	vec3 perturbNormalArb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
		vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );
		vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );
		vec3 vN = surf_norm;
		vec3 R1 = cross( vSigmaY, vN );
		vec3 R2 = cross( vN, vSigmaX );
		float fDet = dot( vSigmaX, R1 ) * faceDirection;
		vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
		return normalize( abs( fDet ) * surf_norm - vGrad );
	}
#endif`
        : `#ifdef USE_BUMPMAP
	uniform sampler2D bumpMap;
	uniform float bumpScale;

	float sampleMultiBump( vec2 uv ) {
		vec2 bvB = mat2( 0.7986355, -0.6018150, 0.6018150, 0.7986355 ) * uv * 0.371 + vec2( 1.73, 4.19 );
		return texture2D( bumpMap, uv ).x * 0.68 + texture2D( bumpMap, bvB ).x * 0.32;
	}

	vec2 dHdxy_fwd() {
		vec2 dSTdx = dFdx( vBumpMapUv );
		vec2 dSTdy = dFdy( vBumpMapUv );
		float Hll = bumpScale * sampleMultiBump( vBumpMapUv );
		float dBx = bumpScale * sampleMultiBump( vBumpMapUv + dSTdx ) - Hll;
		float dBy = bumpScale * sampleMultiBump( vBumpMapUv + dSTdy ) - Hll;
		return vec2( dBx, dBy );
	}

	vec3 perturbNormalArb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
		vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );
		vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );
		vec3 vN = surf_norm;
		vec3 R1 = cross( vSigmaY, vN );
		vec3 R2 = cross( vN, vSigmaX );
		float fDet = dot( vSigmaX, R1 ) * faceDirection;
		vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
		return normalize( abs( fDet ) * surf_norm - vGrad );
	}
#endif`,
    );
  };
  mat.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// Continuous 360° Procedural Mountain Horizon
// ---------------------------------------------------------------------------

/**
 * Builds a continuous cylindrical mountain-range skirt sculpted with multi-octave
 * ridged noise and altitude/slope vertex coloring. On `coastal`, the `-X` Pacific
 * horizon drops cleanly beneath `COASTAL_WATER_Y` for unobstructed sunset views.
 */
export function buildMountainHorizon(
  theme: ScenicTheme,
  detail?: Pick<TerrainDetailTextures, 'map' | 'bumpMap'>,
  terrainId?: RealTerrainTrackId,
): THREE.Mesh {
  const segs = 144;
  const bands = 7;
  const positions = new Float32Array((segs + 1) * bands * 3);
  const uvs = new Float32Array((segs + 1) * bands * 2);
  const colors = new Float32Array((segs + 1) * bands * 3);
  const indices: number[] = [];
  const tmpColor = new THREE.Color();
  const bakedHorizon =
    terrainId && terrainId in REAL_TERRAIN_TRACKS
      ? REAL_TERRAIN_TRACKS[terrainId].horizonM
      : null;

  for (let s = 0; s <= segs; s++) {
    const frac = s / segs;
    const ang = frac * Math.PI * 2;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);

    const rNoise = ridged2D(cosA * 2.8 + 4.1, sinA * 2.8 - 1.7, 4);
    const detailNoise = fbm2D(cosA * 6.5, sinA * 6.5, 3) * 0.5 + 0.5;
    const baseRadius = 248 + (1 - rNoise) * 26;

    let maxH: number;
    if (bakedHorizon && bakedHorizon.length >= 4) {
      const hLen = bakedHorizon.length;
      const idxF = frac * hLen;
      const i0 = Math.floor(idxF) % hLen;
      const i1 = (i0 + 1) % hLen;
      const ft = idxF - Math.floor(idxF);
      const realH = bakedHorizon[i0] + (bakedHorizon[i1] - bakedHorizon[i0]) * ft;
      maxH = realH + (detailNoise - 0.5) * (theme === 'coastal' && cosA < -0.22 ? 0 : 12);
    } else if (theme === 'alpine') {
      maxH = 44 + rNoise * 98 + detailNoise * 22;
    } else if (theme === 'kyoto') {
      maxH = 26 + rNoise * 56 + detailNoise * 16;
    } else {
      // Coastal: Santa Lucia mountains on +X inland side, open Pacific Ocean on -X
      const inlandMask = smoothstep(-0.22, 0.35, cosA);
      maxH = -18 + inlandMask * (52 + rNoise * 64 + detailNoise * 16);
    }

    for (let b = 0; b < bands; b++) {
      const t = b / (bands - 1);
      const radius = baseRadius + t * 92;
      const profile = Math.pow(t, 0.72);
      const y = -28 + (maxH + 28) * profile + (t > 0.2 ? (detailNoise - 0.5) * 14 * t : 0);

      const vIdx = (s * bands + b) * 3;
      positions[vIdx] = cosA * radius;
      positions[vIdx + 1] = y;
      positions[vIdx + 2] = sinA * radius;

      const uvIdx = (s * bands + b) * 2;
      uvs[uvIdx] = frac * 22;
      uvs[uvIdx + 1] = t * 5;

      if (theme === 'alpine') {
        tmpColor.setHex(0x3a4c56);
        C_TMP_A.setHex(0x64748b);
        tmpColor.lerp(C_TMP_A, smoothstep(0.2, 0.72, t));
        C_TMP_B.setHex(0xe8f1f8);
        tmpColor.lerp(C_TMP_B, smoothstep(0.66, 0.92, t) * (0.65 + rNoise * 0.35));
      } else if (theme === 'coastal') {
        tmpColor.setHex(0x524c4e);
        C_TMP_A.setHex(0x7d6b66);
        tmpColor.lerp(C_TMP_A, smoothstep(0.25, 0.85, t));
      } else {
        tmpColor.setHex(0x284336);
        C_TMP_A.setHex(0x466355);
        tmpColor.lerp(C_TMP_A, smoothstep(0.25, 0.9, t));
      }
      colors[vIdx] = tmpColor.r;
      colors[vIdx + 1] = tmpColor.g;
      colors[vIdx + 2] = tmpColor.b;
    }
  }

  for (let s = 0; s < segs; s++) {
    for (let b = 0; b < bands - 1; b++) {
      const a = s * bands + b;
      const c = (s + 1) * bands + b;
      // Inward-facing winding toward the viewer at the origin
      indices.push(a, a + 1, c);
      indices.push(c, a + 1, c + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    ...(detail
      ? {
          map: detail.map,
          bumpMap: detail.bumpMap,
          bumpScale: 0.45,
        }
      : {}),
    roughness: 0.94,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'mountainHorizon';
  return mesh;
}

// ---------------------------------------------------------------------------
// Animated Reflective Coastal Ocean
// ---------------------------------------------------------------------------

/**
 * Builds a subdivided Pacific Ocean plane at `COASTAL_WATER_Y` with turquoise
 * shoreline-to-deep-blue vertex colors and animated procedural wave normals.
 */
export function buildCoastalOceanMesh(): {
  mesh: THREE.Mesh;
  update: (elapsedSec: number) => void;
} {
  const geo = new THREE.PlaneGeometry(680, 680, 56, 56);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.getAttribute('position');
  const colData = new Float32Array(pos.count * 3);
  const cShallow = new THREE.Color(0x4b7e8c);
  const cMid = new THREE.Color(0x284a68);
  const cDeep = new THREE.Color(0x1b314c);
  const cOut = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    // Shore lies near x = -15; deeper ocean extends toward -X
    const offshoreDist = Math.max(0, -15 - x);
    const tFoam = smoothstep(0, 34, offshoreDist);
    const tDeep = smoothstep(26, 165, offshoreDist);
    cOut.copy(cShallow).lerp(cMid, tFoam).lerp(cDeep, tDeep);
    colData[i * 3] = cOut.r;
    colData[i * 3 + 1] = cOut.g;
    colData[i * 3 + 2] = cOut.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colData, 3));

  // Seamless procedural wave normal map
  const size = 128;
  const nData = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ty = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const tx = (x / size) * Math.PI * 2;
      const dx =
        Math.cos(tx * 2 + Math.sin(ty * 2) * 0.6) * 0.35 +
        Math.cos(tx * 5 - ty * 3) * 0.16;
      const dy =
        Math.sin(ty * 3 + Math.cos(tx * 2) * 0.5) * 0.32 +
        Math.sin(ty * 6 + tx * 2) * 0.15;
      const idx = (y * size + x) * 4;
      nData[idx] = Math.round(Math.max(0, Math.min(255, 128 + dx * 64)));
      nData[idx + 1] = Math.round(Math.max(0, Math.min(255, 128 + dy * 64)));
      nData[idx + 2] = 235;
      nData[idx + 3] = 255;
    }
  }
  const normalMap = new THREE.DataTexture(nData, size, size, THREE.RGBAFormat);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(16, 16);
  normalMap.needsUpdate = true;

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.18,
    metalness: 0.48,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'coastalOcean';
  mesh.position.y = COASTAL_WATER_Y;

  return {
    mesh,
    update(elapsedSec: number) {
      normalMap.offset.x = (elapsedSec * 0.022) % 1;
      normalMap.offset.y = (elapsedSec * 0.015) % 1;
    },
  };
}

let cachedWaterNormalMap: THREE.DataTexture | null = null;

function getSharedWaterNormalMap(): THREE.DataTexture {
  if (cachedWaterNormalMap) return cachedWaterNormalMap;
  const size = 128;
  const nData = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ty = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const tx = (x / size) * Math.PI * 2;
      const dx =
        Math.cos(tx * 2 + Math.sin(ty * 2) * 0.5) * 0.28 +
        Math.cos(tx * 5 - ty * 3) * 0.14;
      const dy =
        Math.sin(ty * 3 + Math.cos(tx * 2) * 0.45) * 0.26 +
        Math.sin(ty * 6 + tx * 2) * 0.12;
      const idx = (y * size + x) * 4;
      nData[idx] = Math.round(Math.max(0, Math.min(255, 128 + dx * 64)));
      nData[idx + 1] = Math.round(Math.max(0, Math.min(255, 128 + dy * 64)));
      nData[idx + 2] = 238;
      nData[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(nData, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 12);
  tex.userData.shared = true;
  tex.needsUpdate = true;
  cachedWaterNormalMap = tex;
  return tex;
}

/**
 * Builds an animated lake or river water surface plane calibrated to Google Maps
 * satellite hues (glacial celadon/sage reservoirs, dark alpine tarn, jade river).
 */
export function buildCorridorWaterSurfaceMesh(
  widthM: number,
  lengthM: number,
  colorHex: number,
  deepColorHex: number,
): {
  mesh: THREE.Mesh;
  update: (elapsedSec: number) => void;
} {
  const geo = new THREE.PlaneGeometry(widthM, lengthM, 14, 24);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.getAttribute('position');
  const colData = new Float32Array(pos.count * 3);
  const cEdge = new THREE.Color(colorHex);
  const cDeep = new THREE.Color(deepColorHex);
  const cOut = new THREE.Color();
  const halfW = Math.max(1, widthM * 0.5);

  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.abs(pos.getX(i)) / halfW);
    cOut.copy(cDeep).lerp(cEdge, smoothstep(0.1, 0.92, t));
    colData[i * 3] = cOut.r;
    colData[i * 3 + 1] = cOut.g;
    colData[i * 3 + 2] = cOut.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colData, 3));

  const baseNorm = getSharedWaterNormalMap();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    normalMap: baseNorm,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.22,
    metalness: 0.38,
    transparent: false,
    opacity: 1.0,
    depthWrite: true,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'corridorWaterSurface';
  return {
    mesh,
    update(elapsedSec: number) {
      baseNorm.offset.x = (elapsedSec * 0.012) % 1;
      baseNorm.offset.y = (elapsedSec * 0.008) % 1;
    },
  };
}

/** Lateral offsets (meters outside the road edge) for curved lake water ribbons. */
export const LAKE_WATER_LAT_OFFSETS = [1.0, 18, 55, 98, 144] as const;

export interface CurvedLakeWaterRibbon {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  uvs: Float32Array;
  update: (elapsedSec: number) => void;
}

/**
 * Builds an opaque road-conforming curved water ribbon whose vertices update in lockstep
 * with the active terrain ribbon window so shorelines stay sealed inside the sculpted bowl.
 */
export function buildCurvedLakeWaterRibbon(
  sliceCount: number,
  colorHex: number,
  deepColorHex: number,
): CurvedLakeWaterRibbon {
  const cols = LAKE_WATER_LAT_OFFSETS.length;
  const vertCount = sliceCount * cols;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);

  const cEdge = new THREE.Color(colorHex);
  const cMid = new THREE.Color(colorHex).lerp(new THREE.Color(deepColorHex), 0.45);
  const cDeep = new THREE.Color(deepColorHex);
  const colPalette = [cEdge, cMid, cDeep, cMid, cEdge];

  for (let s = 0; s < sliceCount; s++) {
    const rowBase = s * cols;
    for (let c = 0; c < cols; c++) {
      const col = colPalette[c];
      const idx = (rowBase + c) * 3;
      colors[idx] = col.r;
      colors[idx + 1] = col.g;
      colors[idx + 2] = col.b;
    }
  }

  const indices: number[] = [];
  for (let s = 0; s < sliceCount - 1; s++) {
    const rowA = s * cols;
    const rowB = (s + 1) * cols;
    for (let c = 0; c < cols - 1; c++) {
      const a = rowA + c;
      const b = rowB + c;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.setDrawRange(0, 0);

  const baseNorm = getSharedWaterNormalMap();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    normalMap: baseNorm,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughness: 0.22,
    metalness: 0.32,
    transparent: false,
    depthWrite: true,
    side: THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geometry, mat);
  mesh.name = 'curvedLakeWaterRibbon';
  mesh.frustumCulled = false;

  return {
    mesh,
    geometry,
    positions,
    uvs,
    update(elapsedSec: number) {
      baseNorm.offset.x = (elapsedSec * 0.012) % 1;
      baseNorm.offset.y = (elapsedSec * 0.008) % 1;
    },
  };
}
