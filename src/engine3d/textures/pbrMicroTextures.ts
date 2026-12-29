import * as THREE from 'three';

export type PbrMicroMaterialKind = 'lycra' | 'bibs' | 'ribbedSock' | 'carbon' | 'skin';

export interface PbrMicroMapSet {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const cachedMicroMaps: Partial<Record<PbrMicroMaterialKind, PbrMicroMapSet | undefined>> = {};

function hash2D(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function tileableValueNoise(
  x: number,
  y: number,
  period: number,
  seed: number,
): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(x0, y0, period, seed);
  const b = hash2D(x0 + 1, y0, period, seed);
  const c = hash2D(x0, y0 + 1, period, seed);
  const d = hash2D(x0 + 1, y0 + 1, period, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/**
 * Builds cached, tileable procedural micro-detail PBR normal + roughness maps
 * for cycling aero jersey (`lycra`, 256×256), compressive matte bib Lycra
 * (`bibs`, 256×256), vertical aero-ribbed knit socks (`ribbedSock`, 256×256),
 * 3K twill `carbon` (128×128), and organic `skin` (128×128).
 * Returns `undefined` in non-DOM environments (Node/Vitest).
 * Textures are marked `userData.shared = true` so `disposeObject3D` preserves the cache.
 */
export function getPbrMicroMaps(kind: PbrMicroMaterialKind): PbrMicroMapSet | undefined {
  if (kind in cachedMicroMaps) return cachedMicroMaps[kind];
  if (typeof document === 'undefined') {
    cachedMicroMaps[kind] = undefined;
    return undefined;
  }

  const size = kind === 'lycra' || kind === 'bibs' || kind === 'ribbedSock' ? 256 : 128;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      if (kind === 'lycra') {
        // 256×256 aero-jersey micro-mesh / dimple weave + subtle macro fabric tension ripples
        const wx = Math.sin(u * Math.PI * 2 * 24);
        const wy = Math.sin(v * Math.PI * 2 * 24);
        const warp = Math.sin((u + v) * Math.PI * 2 * 24);
        const weft = Math.sin((u - v) * Math.PI * 2 * 24);
        const dimpleCellX = Math.sin(u * Math.PI * 2 * 20);
        const dimpleCellY = Math.sin(v * Math.PI * 2 * 20 + (Math.floor(u * 20) % 2) * Math.PI);
        const dimple = Math.max(0, dimpleCellX * dimpleCellY);
        const weave = 0.5 + 0.18 * (wx * wy) + 0.16 * (warp * weft) - dimple * 0.22;
        const ripplePhase = (u * 2 + v * 3) * Math.PI * 2;
        const rippleNoise = tileableValueNoise(u * 4, v * 4, 4, 41) * 1.4;
        const macroRipple =
          (Math.sin(ripplePhase + rippleNoise) * 0.5 + 0.5) * 0.16 +
          (Math.sin((u * 3 - v * 2) * Math.PI * 2 + rippleNoise * 0.8) * 0.5 + 0.5) * 0.08;
        const microGrain = tileableValueNoise(u * 48, v * 48, 48, 11) * 0.1;
        const h = Math.max(0, Math.min(1, weave * 0.72 + macroRipple + microGrain));
        height[idx] = h;
        // Matte aero fabric roughness (0.72–0.90), rougher inside dimples/troughs
        rough[idx] = 0.72 + (1 - h) * 0.18;
      } else if (kind === 'bibs') {
        // 256×256 compressive matte woven Lycra + subtle diagonal tension folds
        const warp = Math.sin(u * Math.PI * 2 * 32) * 0.5 + 0.5;
        const weft = Math.sin(v * Math.PI * 2 * 32) * 0.5 + 0.5;
        const twillPhase = (u * 16 + v * 16) * Math.PI * 2;
        const twill = Math.sin(twillPhase) * 0.5 + 0.5;
        const microWeave = warp * 0.3 + weft * 0.3 + twill * 0.4;
        const foldWarp = tileableValueNoise(u * 4, v * 4, 4, 53) * 1.1;
        const diagFold =
          (Math.sin((u * 3 + v * 2) * Math.PI * 2 + foldWarp) * 0.5 + 0.5) * 0.24 +
          (Math.sin((u * 2 - v * 4) * Math.PI * 2 + foldWarp * 0.7) * 0.5 + 0.5) * 0.1;
        const grain = tileableValueNoise(u * 40, v * 40, 40, 23) * 0.08;
        const h = Math.max(0, Math.min(1, microWeave * 0.58 + diagFold + grain));
        height[idx] = h;
        // Deep matte compression Lycra roughness (0.78–0.94)
        rough[idx] = 0.78 + (1 - h) * 0.16;
      } else if (kind === 'ribbedSock') {
        // 256×256 vertical aero-ribbed knit sock texture (ribs run vertically along V)
        const ribFreq = 16;
        const ribWave = Math.sin(u * Math.PI * 2 * ribFreq);
        const ribProfile = Math.pow(ribWave * 0.5 + 0.5, 0.72);
        const knitCross = Math.sin(v * Math.PI * 2 * 48 + Math.sin(u * Math.PI * 2 * ribFreq) * 0.45);
        const vStitch = knitCross * 0.5 + 0.5;
        const yarnNoise = tileableValueNoise(u * 32, v * 48, 32, 67) * 0.08;
        const h = Math.max(0, Math.min(1, ribProfile * 0.74 + vStitch * 0.18 + yarnNoise));
        height[idx] = h;
        // Matte knit roughness (0.74–0.92), noticeably rougher in rib channels
        rough[idx] = 0.74 + (1 - ribProfile) * 0.14 + (1 - vStitch) * 0.04;
      } else if (kind === 'carbon') {
        // Crisp 8×8 2×2 twill 3K carbon fiber weave + satin/gloss alternating roughness (0.20–0.36)
        const cellX = Math.floor(u * 16);
        const cellY = Math.floor(v * 16);
        const phase = (cellX + cellY) % 4;
        const isWarp = phase < 2;
        const fx = (u * 16) % 1;
        const fy = (v * 16) % 1;
        const crown = isWarp ? Math.sin(fx * Math.PI) : Math.sin(fy * Math.PI);
        const fiber = isWarp
          ? Math.sin(fx * Math.PI * 6) * 0.08
          : Math.sin(fy * Math.PI * 6) * 0.08;
        const h = Math.max(0, Math.min(1, 0.22 + crown * 0.72 + fiber));
        height[idx] = h;
        rough[idx] = isWarp ? 0.20 + (1 - crown) * 0.08 : 0.28 + (1 - crown) * 0.08;
      } else {
        // Subtle multi-frequency skin pore/grain micro-relief + organic roughness (0.48–0.66)
        const n1 = tileableValueNoise(u * 8, v * 8, 8, 3);
        const n2 = tileableValueNoise(u * 16, v * 16, 16, 17);
        const n3 = tileableValueNoise(u * 32, v * 32, 32, 29);
        const pore = n1 * 0.45 + n2 * 0.35 + n3 * 0.2;
        height[idx] = pore;
        rough[idx] = 0.48 + (1 - pore) * 0.18;
      }
    }
  }

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = size;
  normalCanvas.height = size;
  const nCtx = normalCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  if (!nCtx || !rCtx) {
    cachedMicroMaps[kind] = undefined;
    return undefined;
  }

  const nImg = nCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const slopeStrength =
    kind === 'carbon'
      ? 2.4
      : kind === 'ribbedSock'
        ? 2.8
        : kind === 'bibs'
          ? 2.4
          : kind === 'lycra'
            ? 2.2
            : 0.9;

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
      nImg.data[p] = Math.round(((-dx * invLen) * 0.5 + 0.5) * 255);
      nImg.data[p + 1] = Math.round(((-dy * invLen) * 0.5 + 0.5) * 255);
      nImg.data[p + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      nImg.data[p + 3] = 255;

      const rByte = Math.max(0, Math.min(255, Math.round(rough[y * size + x] * 255)));
      rImg.data[p] = rByte;
      rImg.data[p + 1] = rByte;
      rImg.data[p + 2] = rByte;
      rImg.data[p + 3] = 255;
    }
  }

  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = 4;
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.userData.shared = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 4;
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.userData.shared = true;

  const result: PbrMicroMapSet = { normalMap, roughnessMap };
  cachedMicroMaps[kind] = result;
  return result;
}

/**
 * Generates or repairs metric triplanar/box-projected UVs on geometries that lack
 * UVs or have collapsed UV ranges (e.g. cylindrical head UVs clamped below z=1.40).
 * Pass `force = true` to overwrite existing UVs with uniform metric scale.
 * Returns `true` if UVs were written, or `false` if existing UVs were already valid.
 */
export function ensureMetricBoxUvs(
  geometry: THREE.BufferGeometry,
  tileSizeM: number = 0.06,
  force: boolean = false,
): boolean {
  const posAttr = geometry.attributes.position;
  if (!posAttr || posAttr.count === 0) return false;

  const existingUv = geometry.attributes.uv;
  if (!force && existingUv && existingUv.count === posAttr.count) {
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (let i = 0; i < existingUv.count; i++) {
      const u = existingUv.getX(i);
      const v = existingUv.getY(i);
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    if (maxU - minU >= 0.05 && maxV - minV >= 0.05) {
      return false;
    }
  }

  if (!geometry.attributes.normal || geometry.attributes.normal.count !== posAttr.count) {
    geometry.computeVertexNormals();
  }
  const normAttr = geometry.attributes.normal;
  const invTile = 1 / Math.max(0.005, tileSizeM);
  const uvArray = new Float32Array(posAttr.count * 2);

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const nx = Math.abs(normAttr.getX(i));
    const ny = Math.abs(normAttr.getY(i));
    const nz = Math.abs(normAttr.getZ(i));

    let u: number;
    let v: number;
    if (nx >= ny && nx >= nz) {
      u = z * invTile;
      v = y * invTile;
    } else if (ny >= nx && ny >= nz) {
      u = x * invTile;
      v = z * invTile;
    } else {
      u = x * invTile;
      v = y * invTile;
    }
    uvArray[i * 2] = u;
    uvArray[i * 2 + 1] = v;
  }

  geometry.setAttribute('uv', new THREE.BufferAttribute(uvArray, 2));
  return true;
}
