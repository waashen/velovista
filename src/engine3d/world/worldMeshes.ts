import * as THREE from 'three';
import type { ScenicTheme } from '../../types/ride';
import type { ThemeVisuals } from './themes';

/** World length (meters) represented by one full lane-dash cycle of the road texture. */
export const ROAD_TILE_LENGTH_M = 12;

/** Number of 12 m dash cycles bundled into one seamless macro road texture (48 m repeat). */
export const ROAD_PATTERN_TILES = 4;

/** Deterministic seeded PRNG (Mulberry32) so road wear is rich yet identical across loads. */
function makeSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface RoadPalette {
  base: string;
  baseRgb: [number, number, number];
  patch: string;
  trackAlpha: number;
  shoulderColor: string;
  centerDashColor: string;
  shoulderLineColor: string;
  studColor: string;
  edgeSolid: boolean;
  rumbleColor: string;
}

const ROAD_PALETTES: Record<ScenicTheme, RoadPalette> = {
  alpine: {
    base: '#2f3641',
    baseRgb: [47, 54, 65],
    patch: 'rgba(28, 33, 41, 0.56)',
    trackAlpha: 0.24,
    shoulderColor: 'rgba(72, 78, 86, 0.42)',
    centerDashColor: 'rgba(244, 247, 250, 0.9)',
    shoulderLineColor: 'rgba(241, 245, 249, 0.86)',
    studColor: 'rgba(226, 232, 240, 0.85)',
    edgeSolid: false,
    rumbleColor: 'rgba(22, 27, 34, 0.5)',
  },
  coastal: {
    base: '#3b3c42',
    baseRgb: [59, 60, 66],
    patch: 'rgba(38, 39, 44, 0.5)',
    trackAlpha: 0.21,
    shoulderColor: 'rgba(138, 122, 98, 0.34)',
    centerDashColor: 'rgba(250, 204, 21, 0.92)',
    shoulderLineColor: 'rgba(248, 250, 252, 0.88)',
    studColor: 'rgba(251, 191, 36, 0.92)',
    edgeSolid: true,
    rumbleColor: 'rgba(28, 28, 32, 0.46)',
  },
  kyoto: {
    base: '#262b31',
    baseRgb: [38, 43, 49],
    patch: 'rgba(20, 24, 29, 0.62)',
    trackAlpha: 0.26,
    shoulderColor: 'rgba(52, 62, 54, 0.36)',
    centerDashColor: 'rgba(250, 204, 21, 0.9)',
    shoulderLineColor: 'rgba(241, 245, 249, 0.84)',
    studColor: 'rgba(254, 240, 138, 0.86)',
    edgeSolid: true,
    rumbleColor: 'rgba(14, 18, 22, 0.56)',
  },
};

/** Draws a subtle weathered paint rect with micro-scuff specks so markings sit naturally on asphalt. */
function drawWeatheredStripe(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  rng: () => number,
): void {
  // Subtle contact shadow
  ctx.fillStyle = 'rgba(10, 14, 20, 0.28)';
  ctx.fillRect(x + 1, y + 1, w, h);

  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);

  // Subtle tire-wear speckles
  const speckCount = Math.max(8, Math.floor((w * h) / 48));
  ctx.fillStyle = 'rgba(28, 33, 40, 0.22)';
  for (let i = 0; i < speckCount; i++) {
    const sx = x + rng() * w;
    const sy = y + rng() * h;
    ctx.fillRect(sx, sy, 1 + rng() * 2, 1 + rng() * 2.5);
  }
}

/** Draws a crisp cycling sharrow / forward chevron symbol on the lane. */
function drawLaneChevron(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  color: string,
  doubleChevron: boolean,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.lineWidth = 7 * scale;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  const offsets = doubleChevron ? [-18 * scale, 10 * scale] : [0];
  for (const oy of offsets) {
    ctx.beginPath();
    ctx.moveTo(-26 * scale, oy + 20 * scale);
    ctx.lineTo(0, oy - 8 * scale);
    ctx.lineTo(26 * scale, oy + 20 * scale);
    ctx.stroke();
  }
  ctx.restore();
}

export function createRoadTexture(theme: ScenicTheme = 'alpine'): THREE.CanvasTexture {
  const W = 512;
  const H = 512 * ROAD_PATTERN_TILES; // 512 x 2048 = 48 m macro repeat
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const pal = ROAD_PALETTES[theme];
  const seed = theme === 'alpine' ? 101 : theme === 'coastal' ? 202 : 303;
  const rng = makeSeededRng(seed);

  // 1. Base asphalt fill + subtle longitudinal paving-screed tonal bands
  ctx.fillStyle = pal.base;
  ctx.fillRect(0, 0, W, H);

  for (let b = 0; b < 4; b++) {
    const bx = b * (W / 4);
    ctx.fillStyle = b % 2 === 0 ? 'rgba(255, 255, 255, 0.018)' : 'rgba(0, 0, 0, 0.025)';
    ctx.fillRect(bx, 0, W / 4, H);
  }

  // Soft shoulder grit / coastal sand / mossy edge tinting
  const leftShoulderGrad = ctx.createLinearGradient(0, 0, 56, 0);
  leftShoulderGrad.addColorStop(0, pal.shoulderColor);
  leftShoulderGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = leftShoulderGrad;
  ctx.fillRect(0, 0, 56, H);

  const rightShoulderGrad = ctx.createLinearGradient(W, 0, W - 56, 0);
  rightShoulderGrad.addColorStop(0, pal.shoulderColor);
  rightShoulderGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rightShoulderGrad;
  ctx.fillRect(W - 56, 0, 56, H);

  // 2. Multi-scale aggregate grain
  for (let i = 0; i < 28000; i++) {
    const x = Math.floor(rng() * W);
    const y = Math.floor(rng() * H);
    const delta = Math.floor((rng() - 0.5) * 28);
    const r = Math.max(12, Math.min(95, pal.baseRgb[0] + delta));
    const g = Math.max(12, Math.min(98, pal.baseRgb[1] + delta));
    const bl = Math.max(14, Math.min(104, pal.baseRgb[2] + delta + 2));
    const sz = i % 7 === 0 ? 3 : i % 3 === 0 ? 2 : 1;
    ctx.fillStyle = `rgb(${r}, ${g}, ${bl})`;
    ctx.fillRect(x, y, sz, sz);
  }

  // 3. Staggered darker fresh-tarmac repair patches & transverse paving seams
  const patches: Array<[number, number, number, number]> = [
    [54, 180, 146, 190],
    [298, 690, 152, 240],
    [40, 1210, 195, 145],
    [270, 1660, 165, 220],
  ];
  for (const [px, py, pw, ph] of patches) {
    ctx.fillStyle = pal.patch;
    ctx.fillRect(px, py, pw, ph);
    // Faint seam rim around patch
    ctx.strokeStyle = 'rgba(12, 15, 20, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(px, py, pw, ph);
    // Sprinkle finer dark aggregate inside patch
    for (let j = 0; j < 260; j++) {
      const gx = px + rng() * pw;
      const gy = py + rng() * ph;
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.12)';
      ctx.fillRect(gx, gy, 2, 2);
    }
  }

  // Faint transverse paving joints (wrap cleanly across 48 m repeat)
  ctx.fillStyle = 'rgba(10, 12, 16, 0.26)';
  for (let tile = 0; tile < ROAD_PATTERN_TILES; tile++) {
    const jy = tile * 512 + Math.floor(rng() * 18);
    ctx.fillRect(28, jy, W - 56, 2);
  }

  // 4. Organic branched tar-sealed bitumen cracks
  ctx.strokeStyle = 'rgba(12, 14, 18, 0.62)';
  ctx.lineCap = 'round';
  for (let c = 0; c < 9; c++) {
    let cx = 60 + rng() * (W - 120);
    let cy = 80 + c * 215 + rng() * 60;
    ctx.lineWidth = 1.6 + rng() * 1.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    const steps = 6 + Math.floor(rng() * 5);
    for (let s = 0; s < steps; s++) {
      cx += (rng() - 0.5) * 34;
      cy += 10 + rng() * 24;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
    // Occasional hairline branch
    if (c % 2 === 0) {
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + (rng() - 0.5) * 38, cy + 16 + rng() * 18);
      ctx.stroke();
    }
  }

  // 5. Worn tire tracks along both lanes
  for (const tx of [88, 160, 352, 424]) {
    const tg = ctx.createLinearGradient(tx - 24, 0, tx + 24, 0);
    tg.addColorStop(0, 'rgba(8, 12, 18, 0)');
    tg.addColorStop(0.5, `rgba(8, 12, 18, ${pal.trackAlpha})`);
    tg.addColorStop(1, 'rgba(8, 12, 18, 0)');
    ctx.fillStyle = tg;
    ctx.fillRect(tx - 24, 0, 48, H);
  }

  // 6. Shoulder milled rumble strips outside outer lines
  ctx.fillStyle = pal.rumbleColor;
  for (let y = 12; y < H; y += 32) {
    ctx.fillRect(6, y, 10, 8);
    ctx.fillRect(W - 16, y, 10, 8);
  }

  // 7. Outer shoulder lines (segmented for Alpine mountain roads, continuous for Coastal/Kyoto)
  if (pal.edgeSolid) {
    drawWeatheredStripe(ctx, 20, 0, 11, H, pal.shoulderLineColor, rng);
    drawWeatheredStripe(ctx, W - 31, 0, 11, H, pal.shoulderLineColor, rng);
    if (theme === 'kyoto') {
      // Diagonal hatched gutter accent & occasional drainage grate mark on Kyoto shoulder
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.25)';
      ctx.lineWidth = 4;
      for (let y = 32; y < H; y += 96) {
        ctx.beginPath();
        ctx.moveTo(2, y);
        ctx.lineTo(18, y + 18);
        ctx.moveTo(W - 2, y);
        ctx.lineTo(W - 18, y + 18);
        ctx.stroke();
      }
      for (const gy of [420, 1444]) {
        ctx.fillStyle = 'rgba(15, 20, 26, 0.85)';
        ctx.fillRect(2, gy, 16, 44);
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.6)';
        ctx.lineWidth = 1.5;
        for (let bar = 6; bar < 42; bar += 6) {
          ctx.beginPath();
          ctx.moveTo(4, gy + bar);
          ctx.lineTo(16, gy + bar);
          ctx.stroke();
        }
      }
    }
  } else {
    // Alpine crisp segmented outer shoulder dashes (6 m paint / 2 m gap)
    for (let y = 0; y < H; y += 256) {
      drawWeatheredStripe(ctx, 20, y + 20, 11, 212, pal.shoulderLineColor, rng);
      drawWeatheredStripe(ctx, W - 31, y + 20, 11, 212, pal.shoulderLineColor, rng);
    }
  }

  // 8. Theme-distinct center dashes across the 48 m cycle (4 x 512px = 2048px)
  for (let tile = 0; tile < ROAD_PATTERN_TILES; tile++) {
    const baseY = tile * 512;
    if (theme === 'alpine') {
      // European mountain pass dashes: 3 m crisp white + 9 m gap, warning double-dash on tile 2
      if (tile === 2) {
        drawWeatheredStripe(ctx, 240, baseY + 64, 10, 152, pal.centerDashColor, rng);
        drawWeatheredStripe(ctx, 262, baseY + 64, 10, 152, pal.centerDashColor, rng);
        drawWeatheredStripe(ctx, 249, baseY + 308, 14, 136, pal.centerDashColor, rng);
      } else {
        drawWeatheredStripe(ctx, 249, baseY + 188, 14, 136, pal.centerDashColor, rng);
      }
      // Subtle reflective cat's-eye stud between dashes
      ctx.fillStyle = pal.studColor;
      ctx.fillRect(252, baseY + 42, 8, 8);
    } else if (theme === 'coastal') {
      // Highway 1 coastal amber center line with passing-zone solid/dashed pair on tile 1
      if (tile === 1) {
        drawWeatheredStripe(ctx, 240, baseY + 16, 10, 480, pal.centerDashColor, rng);
        drawWeatheredStripe(ctx, 262, baseY + 140, 10, 180, pal.centerDashColor, rng);
      } else {
        drawWeatheredStripe(ctx, 249, baseY + 148, 14, 168, pal.centerDashColor, rng);
      }
      // Botts' dots amber reflectors
      ctx.fillStyle = pal.studColor;
      ctx.beginPath();
      ctx.arc(256, baseY + 64, 4.5, 0, Math.PI * 2);
      ctx.arc(256, baseY + 412, 4.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Kyoto mountain road: crisp amber center dashes with double-line cadence near curve (tile 3)
      if (tile === 3) {
        drawWeatheredStripe(ctx, 242, baseY + 40, 9, 432, pal.centerDashColor, rng);
        drawWeatheredStripe(ctx, 261, baseY + 40, 9, 432, pal.centerDashColor, rng);
      } else {
        drawWeatheredStripe(ctx, 249, baseY + 164, 14, 160, pal.centerDashColor, rng);
      }
      ctx.fillStyle = pal.studColor;
      ctx.fillRect(252, baseY + 60, 8, 8);
    }
  }

  // 9. One painted lane chevron / arrow per 48 m macro cycle (in rider's +X right-hand lane)
  drawLaneChevron(
    ctx,
    376,
    980,
    0.95,
    theme === 'coastal' ? 'rgba(248, 250, 252, 0.42)' : 'rgba(241, 245, 249, 0.36)',
    theme !== 'kyoto',
  );

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a matching seamless bump texture for the 48 m road cycle so sunlight
 * picks up aggregate grain, bitumen cracks, rumble strips, and raised paint edges.
 */
export function createRoadBumpTexture(theme: ScenicTheme = 'alpine'): THREE.CanvasTexture {
  const W = 256;
  const H = 256 * ROAD_PATTERN_TILES;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const rng = makeSeededRng(theme === 'alpine' ? 401 : theme === 'coastal' ? 502 : 603);

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, W, H);

  // Fine stone aggregate micro-relief
  for (let i = 0; i < 18000; i++) {
    const x = Math.floor(rng() * W);
    const y = Math.floor(rng() * H);
    const v = 104 + Math.floor(rng() * 52);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Slightly recessed patch edges & cracks
  ctx.strokeStyle = '#383838';
  ctx.lineWidth = 2;
  for (let tile = 0; tile < ROAD_PATTERN_TILES; tile++) {
    ctx.fillStyle = '#484848';
    ctx.fillRect(14, tile * 256, W - 28, 2);
  }

  // Milled shoulder rumble strip grooves
  ctx.fillStyle = '#282828';
  for (let y = 6; y < H; y += 16) {
    ctx.fillRect(3, y, 5, 4);
    ctx.fillRect(W - 8, y, 5, 4);
  }

  // Raised center paint dash relief
  ctx.fillStyle = '#b4b4b4';
  for (let tile = 0; tile < ROAD_PATTERN_TILES; tile++) {
    ctx.fillRect(124, tile * 256 + 88, 7, 72);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Builds a theme-appropriate roadside delineator/guide post with reflector strip. */
export function buildRoadsideDelineator(theme: ScenicTheme): THREE.Group {
  const g = new THREE.Group();
  const isCoastal = theme === 'coastal';
  const postMat = new THREE.MeshStandardMaterial({
    color: isCoastal ? 0x8b6f4e : 0xf1f5f9,
    roughness: isCoastal ? 0.85 : 0.48,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: isCoastal ? 0xf59e0b : 0xef4444,
    emissive: new THREE.Color(isCoastal ? 0xb45309 : 0x7f1d1d),
    emissiveIntensity: 0.35,
    roughness: 0.3,
  });
  const post = new THREE.Mesh(
    isCoastal
      ? new THREE.BoxGeometry(0.11, 0.92, 0.11)
      : new THREE.BoxGeometry(0.1, 1.0, 0.055),
    postMat,
  );
  post.position.y = isCoastal ? 0.46 : 0.5;
  post.castShadow = true;
  g.add(post);

  const reflector = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.18, 0.07), capMat);
  reflector.position.y = isCoastal ? 0.72 : 0.78;
  g.add(reflector);
  return g;
}

/** Builds a road-hugging surface decal (`chevrons`, `patch`, or `km-bar`) with polygonOffset. */
export function buildRoadSurfaceDecal(
  variant: 'chevrons' | 'patch' | 'km-bar',
  theme: ScenicTheme,
): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  if (variant === 'chevrons') {
    const col = theme === 'coastal' ? 'rgba(250, 204, 21, 0.62)' : 'rgba(241, 245, 249, 0.55)';
    drawLaneChevron(ctx, 128, 128, 1.85, col, true);
  } else if (variant === 'km-bar') {
    ctx.fillStyle = theme === 'coastal' ? 'rgba(251, 191, 36, 0.58)' : 'rgba(248, 250, 252, 0.52)';
    for (let x = 14; x < 244; x += 40) {
      ctx.fillRect(x, 108, 26, 40);
    }
  } else {
    ctx.fillStyle = 'rgba(18, 22, 28, 0.52)';
    ctx.fillRect(28, 42, 200, 172);
    ctx.strokeStyle = 'rgba(10, 12, 16, 0.6)';
    ctx.lineWidth = 4;
    ctx.strokeRect(28, 42, 200, 172);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const sizeX = variant === 'km-bar' ? 7.4 : variant === 'patch' ? 3.8 : 2.6;
  const sizeZ = variant === 'km-bar' ? 1.8 : variant === 'patch' ? 4.8 : 3.2;
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    roughness: variant === 'patch' ? 0.92 : 0.78,
    metalness: 0.02,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(sizeX, sizeZ), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}

export function createSkyDome(t: ThemeVisuals): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, t.skyTop);
  grad.addColorStop(0.45, t.skyMid);
  grad.addColorStop(0.56, t.skyHorizon);
  grad.addColorStop(1.0, t.skyTop);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const geo = new THREE.SphereGeometry(380, 24, 18);
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false });
  return new THREE.Mesh(geo, mat);
}

export {
  buildSceneryProp,
  buildBackgroundTreeProp,
  computeCameraViewDepthM,
  createGroundContactShadow,
  wrapPropWithLod,
  REGIONAL_FLORA_SPECIES,
  createGrassClumpGeometry,
  getRegionalGrassPalette,
  getRegionalGrassTexture,
  createVergeAccentGeometry,
  getRegionalAccentPalette,
  getRegionalAccentTexture,
  getThemeFloraDensityConfig,
  evaluateRoadsideFloraVisibility,
  type FloraLodOptions,
  type ThemeFloraDensityConfig,
} from './regionalFlora';
export {
  EZ_TREE_SPECIES,
  createEzTreeTemplateCache,
  loadEzTreeTemplateCache,
  disposeEzTreeTemplateCache,
  type EzTreeTemplateCache,
} from './ezTreeFactory';
export {
  TERRAIN_LAT_OFFSETS,
  TERRAIN_COLS_PER_SIDE,
  COASTAL_WATER_Y,
  fbm2D,
  sampleTerrainOffsetY,
  sampleTerrainLandcover,
  sampleTerrainColor,
  createTerrainDetailTexture,
  getTerrainDetailTexture,
  getRockPbrTextures,
  applyTerrainAntiTilingShader,
  buildMountainHorizon,
  buildCoastalOceanMesh,
  buildCorridorWaterSurfaceMesh,
  LAKE_WATER_LAT_OFFSETS,
  buildCurvedLakeWaterRibbon,
  type CurvedLakeWaterRibbon,
  type RockPbrTextures,
  type TerrainDetailTextures,
} from './terrainEngine';

export function buildArchGantry(label: string, colorHex: number): THREE.Group {
  const g = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.6 });
  const glowMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: new THREE.Color(colorHex),
    emissiveIntensity: 0.85,
    roughness: 0.25,
  });

  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.45, 6.2, 0.45), postMat);
    post.position.set(s * 5.2, 3.1, 0);
    post.castShadow = true;
    g.add(post);

    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 5.8, 0.5), glowMat);
    strip.position.set(s * 4.92, 3.0, 0);
    g.add(strip);
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = `#${colorHex.toString(16).padStart(6, '0')}`;
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = '#090d14';
  ctx.font = '800 32px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 48, 476);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(10.8, 1.35, 0.35),
    new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.35,
      emissive: new THREE.Color(colorHex),
      emissiveIntensity: 0.2,
    }),
  );
  banner.position.set(0, 5.85, 0);
  g.add(banner);
  return g;
}

export interface VolumetricSunRig {
  root: THREE.Group;
  sunDirection: THREE.Vector3;
  update: (elapsedSec: number) => void;
}

/**
 * Builds a zero-DOM atmospheric sun disc, soft corona halo, and additive-blended
 * fake volumetric god-ray shafts tuned per scenic world.
 */
export function buildVolumetricSunRig(theme: ScenicTheme): VolumetricSunRig {
  const root = new THREE.Group();
  root.name = 'volumetricSunRig';

  const cfg =
    theme === 'coastal'
      ? {
          dir: new THREE.Vector3(-0.74, 0.22, 0.63).normalize(),
          coreHex: 0xffe5ad,
          haloHex: 0xff8c4c,
          rayHex: 0xffb878,
          rayOpacity: 0.125,
          rayCount: 5,
          rayWidth: 16,
          rayLen: 105,
        }
      : theme === 'kyoto'
        ? {
            dir: new THREE.Vector3(0.5, 0.56, 0.66).normalize(),
            coreHex: 0xfff5d8,
            haloHex: 0xe8e0bd,
            rayHex: 0xf5efc8,
            rayOpacity: 0.105,
            rayCount: 6,
            rayWidth: 8.5,
            rayLen: 88,
          }
        : {
            dir: new THREE.Vector3(0.52, 0.62, 0.59).normalize(),
            coreHex: 0xfff8e6,
            haloHex: 0xffd9a0,
            rayHex: 0xfff2d6,
            rayOpacity: 0.085,
            rayCount: 5,
            rayWidth: 11,
            rayLen: 92,
          };

  // 1. Radial soft glow DataTexture for sun core & atmospheric corona
  const glowSize = 64;
  const glowData = new Uint8Array(glowSize * glowSize * 4);
  const gHalf = (glowSize - 1) / 2;
  for (let y = 0; y < glowSize; y++) {
    for (let x = 0; x < glowSize; x++) {
      const r = Math.min(1, Math.hypot((x - gHalf) / gHalf, (y - gHalf) / gHalf));
      const a = Math.round(Math.pow(1 - r, 2.4) * 255);
      const idx = (y * glowSize + x) * 4;
      glowData[idx] = 255;
      glowData[idx + 1] = 255;
      glowData[idx + 2] = 255;
      glowData[idx + 3] = a;
    }
  }
  const glowTex = new THREE.DataTexture(glowData, glowSize, glowSize, THREE.RGBAFormat);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  glowTex.needsUpdate = true;

  const coreSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: cfg.coreHex,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }),
  );
  coreSprite.position.copy(cfg.dir).multiplyScalar(290);
  coreSprite.scale.set(34, 34, 1);
  root.add(coreSprite);

  const haloSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: cfg.haloHex,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }),
  );
  haloSprite.position.copy(cfg.dir).multiplyScalar(292);
  haloSprite.scale.set(128, 128, 1);
  root.add(haloSprite);

  // 2. Soft streaked beam DataTexture for additive volumetric light shafts
  const bw = 64;
  const bh = 128;
  const beamData = new Uint8Array(bw * bh * 4);
  for (let y = 0; y < bh; y++) {
    const v = y / (bh - 1);
    const vFade = Math.sin(v * Math.PI) * (0.45 + 0.55 * v);
    for (let x = 0; x < bw; x++) {
      const u = x / (bw - 1);
      const cx = (u - 0.5) * 2;
      const hBell = Math.exp(-cx * cx * 3.8);
      const striation = 0.78 + 0.22 * Math.sin(u * Math.PI * 10 + v * 0.6);
      const a = Math.round(Math.max(0, Math.min(1, hBell * vFade * striation)) * 255);
      const idx = (y * bw + x) * 4;
      beamData[idx] = 255;
      beamData[idx + 1] = 255;
      beamData[idx + 2] = 255;
      beamData[idx + 3] = a;
    }
  }
  const beamTex = new THREE.DataTexture(beamData, bw, bh, THREE.RGBAFormat);
  beamTex.colorSpace = THREE.SRGBColorSpace;
  beamTex.needsUpdate = true;

  const upVec = new THREE.Vector3(0, 1, 0);
  const rayQuat = new THREE.Quaternion().setFromUnitVectors(upVec, cfg.dir);
  const rayMats: THREE.MeshBasicMaterial[] = [];

  for (let i = 0; i < cfg.rayCount; i++) {
    const t = cfg.rayCount > 1 ? i / (cfg.rayCount - 1) : 0.5;
    const zDist = 26 + t * 106;
    const xSide =
      theme === 'coastal'
        ? -24 - (i % 3) * 14
        : (i % 2 === 0 ? 1 : -1) * (8 + (i % 3) * 6);
    const yBase = theme === 'coastal' ? 8 + (i % 2) * 8 : 20 + (i % 3) * 5;

    const rayMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      color: cfg.rayHex,
      transparent: true,
      opacity: cfg.rayOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    rayMats.push(rayMat);

    const rayGeo = new THREE.PlaneGeometry(cfg.rayWidth * (0.85 + (i % 3) * 0.2), cfg.rayLen);
    const shaftGroup = new THREE.Group();
    shaftGroup.position.set(xSide, yBase, zDist);
    shaftGroup.quaternion.copy(rayQuat);

    const p1 = new THREE.Mesh(rayGeo, rayMat);
    const p2 = new THREE.Mesh(rayGeo, rayMat);
    p2.rotation.y = Math.PI / 2;
    shaftGroup.add(p1, p2);
    root.add(shaftGroup);
  }

  return {
    root,
    sunDirection: cfg.dir,
    update(elapsedSec: number) {
      for (let i = 0; i < rayMats.length; i++) {
        rayMats[i].opacity = cfg.rayOpacity * (0.84 + 0.16 * Math.sin(elapsedSec * 0.45 + i * 1.3));
      }
    },
  };
}
