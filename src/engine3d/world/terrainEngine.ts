import * as THREE from 'three';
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

/**
 * Computes vertical terrain displacement relative to the road elevation at
 * (`worldX`, `worldZ`) and distance `latM` outside the road edge.
 */
export function sampleTerrainOffsetY(
  worldX: number,
  worldZ: number,
  latM: number,
  side: 'left' | 'right',
  theme: ScenicTheme,
): number {
  if (latM <= 0) {
    return -0.04 - Math.abs(latM) * 0.06;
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

/**
 * Deterministic biome color splatting based on road shoulder proximity, local
 * terrain slope, relative altitude, and multi-scale FBM micro-variation.
 */
export function sampleTerrainColor(
  offsetY: number,
  slope: number,
  latM: number,
  worldX: number,
  worldZ: number,
  theme: ScenicTheme,
  out: THREE.Color,
): void {
  const n = fbm2D(worldX * 0.055, worldZ * 0.055, 2) * 0.5 + 0.5;
  const n2 = fbm2D(worldX * 0.13 + 7.1, worldZ * 0.13 - 3.9, 2) * 0.5 + 0.5;
  const shoulderBlend = 1 - smoothstep(0.0, 2.2, latM);

  if (theme === 'alpine') {
    // Grass / alpine meadow base with subtle heather & dry turf variation
    C_TMP_A.setHex(0x3e703d);
    C_TMP_B.setHex(0x558742);
    out.copy(C_TMP_A).lerp(C_TMP_B, n);
    C_TMP_C.setHex(0x6b7c46);
    out.lerp(C_TMP_C, smoothstep(0.62, 0.94, n2) * 0.28);

    // Compacted alpine gravel shoulder
    C_TMP_C.setHex(0x706c64);
    out.lerp(C_TMP_C, shoulderBlend * 0.85);

    // Exposed Swiss grey granite rock & scree on steeper faces
    const rockFactor = smoothstep(0.36, 0.72, slope);
    C_TMP_C.setHex(0x626c78);
    C_TMP_D.setHex(0x848d99);
    C_TMP_C.lerp(C_TMP_D, n * 0.65 + n2 * 0.35);
    out.lerp(C_TMP_C, rockFactor);

    // High alpine snowfields on upper gentler ridges
    const snowAlt = smoothstep(20, 32, offsetY + (n - 0.5) * 6 + (n2 - 0.5) * 3);
    const snowSlope = 1 - smoothstep(0.55, 0.82, slope);
    C_TMP_D.setHex(0xe6eff6);
    out.lerp(C_TMP_D, snowAlt * snowSlope);
    applyBakedTerrainLighting(out, n, slope, offsetY);
    return;
  }

  if (theme === 'coastal') {
    // Golden coastal chaparral & olive sage scrub with ochre soil patches
    C_TMP_A.setHex(0x827d4e);
    C_TMP_B.setHex(0x5a6e47);
    out.copy(C_TMP_A).lerp(C_TMP_B, n);
    C_TMP_D.setHex(0x9c8b5c);
    out.lerp(C_TMP_D, smoothstep(0.58, 0.9, n) * 0.55);
    C_TMP_C.setHex(0x9a7d56);
    out.lerp(C_TMP_C, smoothstep(0.66, 0.96, n2) * 0.26);

    // Sandy highway shoulder
    C_TMP_C.setHex(0x8f7e62);
    out.lerp(C_TMP_C, shoulderBlend * 0.88);

    // Warm Big Sur sandstone cliff faces
    const rockFactor = smoothstep(0.34, 0.7, slope);
    C_TMP_C.setHex(0x8a7560);
    C_TMP_D.setHex(0x6b5d56);
    C_TMP_C.lerp(C_TMP_D, n * 0.6 + n2 * 0.4);
    out.lerp(C_TMP_C, rockFactor);

    // Wet dark basalt near tidal zone
    const wetFactor = 1 - smoothstep(-13.0, -8.5, offsetY);
    C_TMP_D.setHex(0x2f3136);
    out.lerp(C_TMP_D, wetFactor * 0.85);
    applyBakedTerrainLighting(out, n, slope, offsetY);
    return;
  }

  // Kyoto mossy emerald forest floor & damp earth shoulder
  C_TMP_A.setHex(0x285434);
  C_TMP_B.setHex(0x36693d);
  out.copy(C_TMP_A).lerp(C_TMP_B, n);
  C_TMP_D.setHex(0x4a5e35);
  out.lerp(C_TMP_D, smoothstep(0.6, 0.95, n2) * 0.28);

  C_TMP_C.setHex(0x46523d);
  out.lerp(C_TMP_C, shoulderBlend * 0.82);

  // Mossy slate on steeper hillside cuts
  const rockFactor = smoothstep(0.38, 0.74, slope);
  C_TMP_C.setHex(0x46524d);
  C_TMP_D.setHex(0x5b6762);
  C_TMP_C.lerp(C_TMP_D, n * 0.65 + n2 * 0.35);
  out.lerp(C_TMP_C, rockFactor);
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
 * skips bump fetches past `105 m` and high-frequency albedo fetches past `115 m`.
 */
export function applyTerrainAntiTilingShader(
  mat: THREE.MeshStandardMaterial,
  enableDistanceLod = true,
): void {
  mat.customProgramCacheKey = () =>
    enableDistanceLod ? 'velovista-terrain-antitile-lod-v2' : 'velovista-terrain-antitile-full-v2';
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      enableDistanceLod
        ? `#ifdef USE_MAP
	float tvDist = length( vViewPosition );
	vec2 tvB = mat2( 0.7986355, -0.6018150, 0.6018150, 0.7986355 ) * vMapUv * 0.371 + vec2( 1.73, 4.19 );
	vec2 tvC = mat2( -0.5299193, -0.8480481, 0.8480481, -0.5299193 ) * vMapUv * 0.137 + vec2( 3.11, 0.87 );
	vec4 tapB = texture2D( map, tvB );
	vec4 tapC = texture2D( map, tvC );
	vec4 sampledDiffuseColor = tapB;
	if ( tvDist < 115.0 ) {
		vec4 tapA = texture2D( map, vMapUv );
		float blendW = clamp( 0.30 + 0.38 * tapC.g, 0.18, 0.70 );
		float nearFade = 1.0 - smoothstep( 55.0, 115.0, tvDist );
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
		float bumpFade = 1.0 - smoothstep( 45.0, 105.0, length( vViewPosition ) );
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
): THREE.Mesh {
  const segs = 144;
  const bands = 7;
  const stride = segs + 1;
  const positions = new Float32Array(stride * bands * 3);
  const uvs = new Float32Array(stride * bands * 2);
  const colors = new Float32Array(stride * bands * 3);
  const indices: number[] = [];
  const tmpColor = new THREE.Color();

  for (let s = 0; s <= segs; s++) {
    const frac = s / segs;
    const ang = frac * Math.PI * 2;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);

    const rNoise = ridged2D(cosA * 2.8 + 4.1, sinA * 2.8 - 1.7, 4);
    const detailNoise = fbm2D(cosA * 6.5, sinA * 6.5, 3) * 0.5 + 0.5;
    const baseRadius = 248 + (1 - rNoise) * 26;

    let maxH: number;
    if (theme === 'alpine') {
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
  const cShallow = new THREE.Color(0x3ba8b8);
  const cMid = new THREE.Color(0x1b6d94);
  const cDeep = new THREE.Color(0x0f3b61);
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
