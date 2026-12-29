import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { GraphicsQuality, LodAggressiveness } from '../../types/ride';

export interface LodDistancePreset {
  lodNearM: number;
  lodFarM: number;
  grassFadeStartM: number;
  grassFadeEndM: number;
  terrainShaderLod: boolean;
  riderIkLod: boolean;
}

export const LOD_DISTANCE_PRESETS: Record<LodAggressiveness, LodDistancePreset> = {
  off: {
    lodNearM: 1000,
    lodFarM: 1200,
    grassFadeStartM: 400,
    grassFadeEndM: 450,
    terrainShaderLod: false,
    riderIkLod: false,
  },
  mild: {
    lodNearM: 95,
    lodFarM: 170,
    grassFadeStartM: 75,
    grassFadeEndM: 125,
    terrainShaderLod: true,
    riderIkLod: true,
  },
  average: {
    lodNearM: 62,
    lodFarM: 122,
    grassFadeStartM: 52,
    grassFadeEndM: 92,
    terrainShaderLod: true,
    riderIkLod: true,
  },
  aggressive: {
    lodNearM: 36,
    lodFarM: 78,
    grassFadeStartM: 32,
    grassFadeEndM: 60,
    terrainShaderLod: true,
    riderIkLod: true,
  },
};

export interface GraphicsQualityPreset {
  maxDpr: number;
  shadowMapSize: number;
  antialias: boolean;
  floraScale: number;
  useEzTrees: boolean;
  treeShadows: boolean;
  grassReceiveShadow: boolean;
  otherRiderShadows: boolean;
  ambientRiderCount: number;
  terrainAntiTile: boolean;
  lodNearM: number;
  lodFarM: number;
  grassFadeStartM: number;
  grassFadeEndM: number;
}

export const GRAPHICS_QUALITY_PRESETS: Record<GraphicsQuality, GraphicsQualityPreset> = {
  eco: {
    maxDpr: 2.0,
    shadowMapSize: 1024,
    antialias: true,
    floraScale: 0.45,
    useEzTrees: false,
    treeShadows: false,
    grassReceiveShadow: false,
    otherRiderShadows: false,
    ambientRiderCount: 0,
    terrainAntiTile: false,
    lodNearM: 38,
    lodFarM: 82,
    grassFadeStartM: 34,
    grassFadeEndM: 64,
  },
  balanced: {
    maxDpr: 2.0,
    shadowMapSize: 1024,
    antialias: true,
    floraScale: 0.8,
    useEzTrees: true,
    treeShadows: false,
    grassReceiveShadow: true,
    otherRiderShadows: false,
    ambientRiderCount: 1,
    terrainAntiTile: true,
    lodNearM: 62,
    lodFarM: 122,
    grassFadeStartM: 52,
    grassFadeEndM: 92,
  },
  ultra: {
    maxDpr: 2.0,
    shadowMapSize: 2048,
    antialias: true,
    floraScale: 1.0,
    useEzTrees: true,
    treeShadows: true,
    grassReceiveShadow: true,
    otherRiderShadows: true,
    ambientRiderCount: 2,
    terrainAntiTile: true,
    lodNearM: 92,
    lodFarM: 165,
    grassFadeStartM: 72,
    grassFadeEndM: 120,
  },
};

export interface ConfiguredRendererOptions {
  antialias?: boolean;
  alpha?: boolean;
  shadowMapSize?: number;
  maxDpr?: number;
  toneMappingExposure?: number;
}

/**
 * Creates a WebGLRenderer configured with clamped DPR (default <= 2), soft PCF shadows,
 * ACES Filmic tone mapping, and sRGB output color space.
 */
export function createConfiguredRenderer(
  options: ConfiguredRendererOptions = {},
): THREE.WebGLRenderer {
  const {
    antialias = true,
    alpha = false,
    maxDpr = 2,
    toneMappingExposure = 1.08,
  } = options;

  const renderer = new THREE.WebGLRenderer({
    antialias,
    alpha,
    powerPreference: 'high-performance',
  });

  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  renderer.setPixelRatio(Math.min(dpr, maxDpr));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = toneMappingExposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  return renderer;
}

/**
 * Generates a prefiltered studio PMREM environment map from Three.js `RoomEnvironment`
 * for realistic glossy, carbon, metallic, and eyewear reflections.
 * Call `dispose()` on unmount to release the GPU render target.
 */
export function createStudioEnvironment(
  renderer: THREE.WebGLRenderer,
  sigma: number = 0.04,
): { envMap: THREE.Texture; dispose: () => void } {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const rt = pmrem.fromScene(room, sigma);
  room.dispose();
  pmrem.dispose();
  return {
    envMap: rt.texture,
    dispose: () => rt.dispose(),
  };
}

/**
 * Releases WebGL resources, forces context loss, and detaches the canvas element.
 */
export function teardownRenderer(renderer: THREE.WebGLRenderer): void {
  renderer.dispose();
  try {
    renderer.forceContextLoss();
  } catch {
    // Ignore environments/contexts that do not support explicit context loss
  }
  const el = renderer.domElement;
  if (el?.parentNode) {
    el.parentNode.removeChild(el);
  }
}
