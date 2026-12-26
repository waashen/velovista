import * as THREE from 'three';

export interface ConfiguredRendererOptions {
  antialias?: boolean;
  alpha?: boolean;
  shadowMapSize?: number;
  toneMappingExposure?: number;
}

/**
 * Creates a WebGLRenderer configured with clamped DPR (<= 2), soft PCF shadows,
 * ACES Filmic tone mapping, and sRGB output color space.
 */
export function createConfiguredRenderer(
  options: ConfiguredRendererOptions = {},
): THREE.WebGLRenderer {
  const {
    antialias = true,
    alpha = false,
    toneMappingExposure = 1.08,
  } = options;

  const renderer = new THREE.WebGLRenderer({
    antialias,
    alpha,
    powerPreference: 'high-performance',
  });

  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  renderer.setPixelRatio(Math.min(dpr, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = toneMappingExposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  return renderer;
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
