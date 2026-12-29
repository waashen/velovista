import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  GraphicsQuality,
  LodAggressiveness,
  ScenicTheme,
  ShadowSoftness,
} from '../../types/ride';
import type { ThemeVisuals } from '../world/themes';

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

export const RIDER_SHADOW_LAYER = 1;
export const WORLD_SHADOW_LAYER = 2;

const DIR_SHADOW_LINE =
  'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';

const DUAL_CRISP_RIDER_SHADOW_SNIPPET = `#if ( UNROLLED_LOOP_INDEX == 0 ) && ( NUM_DIR_LIGHT_SHADOWS > 1 )
{
	float vvWorldShadow = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ 0 ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ 0 ] ) : 1.0;
	if ( receiveShadow ) {
		DirectionalLightShadow vvRiderShadowLight = directionalLightShadows[ 1 ];
		float vvRiderShadow = getShadow( directionalShadowMap[ 1 ], vvRiderShadowLight.shadowMapSize, vvRiderShadowLight.shadowIntensity, vvRiderShadowLight.shadowBias, vvRiderShadowLight.shadowRadius, vDirectionalShadowCoord[ 1 ] );
		vvWorldShadow = min( vvWorldShadow, vvRiderShadow );
	}
	directLight.color *= vvWorldShadow;
}
#else
directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
#endif`;

/**
 * Patches a `MeshStandardMaterial` so directional light `0` combines soft world
 * shadows (`directionalShadowMap[0]`) with the crisp dedicated main-rider shadow
 * (`directionalShadowMap[1]`) via `min(...)`, preventing double-darkening.
 * Idempotent and safely chains any existing `onBeforeCompile` / cache key.
 */
export function applyDualCrispRiderShadowShader(mat: THREE.MeshStandardMaterial): void {
  const userData = mat.userData as Record<string, unknown>;
  if (userData.vvDualCrispRiderShadowApplied) return;
  userData.vvDualCrispRiderShadowApplied = true;

  const prevOnBeforeCompile = mat.onBeforeCompile;
  const prevCacheKey = mat.customProgramCacheKey;

  mat.customProgramCacheKey = () => {
    const base = typeof prevCacheKey === 'function' ? prevCacheKey.call(mat) : '';
    return `${base}|vv-dual-crisp-rider-shadow-v2`;
  };

  mat.onBeforeCompile = (shader, renderer) => {
    if (typeof prevOnBeforeCompile === 'function') {
      prevOnBeforeCompile.call(mat, shader, renderer);
    }
    const patchedLightsBegin = THREE.ShaderChunk.lights_fragment_begin.replace(
      DIR_SHADOW_LINE,
      DUAL_CRISP_RIDER_SHADOW_SNIPPET,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_begin>',
      patchedLightsBegin,
    );
  };
  mat.needsUpdate = true;
}

export interface ShadowSoftnessPreset {
  enabled: boolean;
  shadowMapType: THREE.ShadowMapType;
  radius: number;
  blurSamples: number;
  bias: number;
  normalBias: number;
  intensity: number;
}

export const SHADOW_SOFTNESS_PRESETS: Record<ShadowSoftness, ShadowSoftnessPreset> = {
  off: {
    enabled: false,
    shadowMapType: THREE.PCFShadowMap,
    radius: 1,
    blurSamples: 8,
    bias: -0.0005,
    normalBias: 0.02,
    intensity: 0,
  },
  crisp: {
    enabled: true,
    shadowMapType: THREE.PCFShadowMap,
    radius: 1.6,
    blurSamples: 8,
    bias: -0.0005,
    normalBias: 0.02,
    intensity: 0.85,
  },
  soft: {
    enabled: true,
    shadowMapType: THREE.VSMShadowMap,
    radius: 4.5,
    blurSamples: 12,
    bias: -0.0004,
    normalBias: 0.025,
    intensity: 0.68,
  },
  'ultra-soft': {
    enabled: true,
    shadowMapType: THREE.VSMShadowMap,
    radius: 8.0,
    blurSamples: 16,
    bias: -0.0004,
    normalBias: 0.035,
    intensity: 0.54,
  },
};

export interface ConfiguredRendererOptions {
  antialias?: boolean;
  alpha?: boolean;
  shadowMapSize?: number;
  shadowEnabled?: boolean;
  shadowMapType?: THREE.ShadowMapType;
  maxDpr?: number;
  toneMappingExposure?: number;
}

/**
 * Creates a WebGLRenderer configured with clamped DPR (default <= 2), soft shadows,
 * ACES Filmic tone mapping, and sRGB output color space.
 */
export function createConfiguredRenderer(
  options: ConfiguredRendererOptions = {},
): THREE.WebGLRenderer {
  const {
    antialias = true,
    alpha = false,
    shadowEnabled = true,
    shadowMapType = THREE.PCFShadowMap,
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
  renderer.shadowMap.enabled = shadowEnabled;
  renderer.shadowMap.type = shadowMapType;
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
 * Generates a theme-matched outdoor sky/ground PMREM environment map (alpine
 * sky+snow, Big Sur sunset+ocean, Kyoto green forest+mist) so glossy bike,
 * helmet, eyewear, and ocean reflections match the active world at zero runtime cost.
 */
export function createOutdoorEnvironment(
  renderer: THREE.WebGLRenderer,
  visuals: ThemeVisuals,
  theme: ScenicTheme,
): { envMap: THREE.Texture; dispose: () => void } {
  const envScene = new THREE.Scene();

  const skyGeo = new THREE.SphereGeometry(20, 24, 16);
  const pos = skyGeo.getAttribute('position');
  const colData = new Float32Array(pos.count * 3);
  const cTop = new THREE.Color(visuals.skyTop);
  const cMid = new THREE.Color(visuals.skyMid);
  const cHor = new THREE.Color(visuals.skyHorizon);
  const cGround = new THREE.Color(
    theme === 'alpine' ? 0x4c6855 : theme === 'coastal' ? 0x2a5468 : 0x284730,
  );
  const cOut = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const ny = Math.max(-1, Math.min(1, pos.getY(i) / 20));
    if (ny >= 0.4) {
      cOut.copy(cMid).lerp(cTop, (ny - 0.4) / 0.6);
    } else if (ny >= 0) {
      cOut.copy(cHor).lerp(cMid, ny / 0.4);
    } else {
      cOut.copy(cHor).lerp(cGround, Math.min(1, -ny / 0.45));
    }
    colData[i * 3] = cOut.r;
    colData[i * 3 + 1] = cOut.g;
    colData[i * 3 + 2] = cOut.b;
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(colData, 3));
  const skyMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  // HDR emissive sun disc along the active theme's sky direction
  const sunGeo = new THREE.SphereGeometry(2.4, 12, 12);
  const sunMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(visuals.sunColor).multiplyScalar(4.2),
  });
  const sunMesh = new THREE.Mesh(sunGeo, sunMat);
  if (theme === 'coastal') {
    sunMesh.position.set(-12, 5, 11);
  } else if (theme === 'kyoto') {
    sunMesh.position.set(9, 11, 13);
  } else {
    sunMesh.position.set(10, 13, 12);
  }
  envScene.add(sunMesh);

  // Soft opposite cool sky-fill bounce disc
  const fillGeo = new THREE.SphereGeometry(4.2, 10, 10);
  const fillMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(visuals.hemiSky).multiplyScalar(1.35),
  });
  const fillMesh = new THREE.Mesh(fillGeo, fillMat);
  fillMesh.position.set(-sunMesh.position.x * 0.75, 10, -sunMesh.position.z * 0.75);
  envScene.add(fillMesh);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(envScene, 0.04);

  skyGeo.dispose();
  skyMat.dispose();
  sunGeo.dispose();
  sunMat.dispose();
  fillGeo.dispose();
  fillMat.dispose();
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
