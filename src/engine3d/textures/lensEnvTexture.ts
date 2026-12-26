import * as THREE from 'three';

let cachedLensEnvMap: THREE.CanvasTexture | null = null;

/**
 * Generates and caches a lightweight equirectangular sky/horizon/asphalt reflection map
 * so curved sunglasses lenses and clearcoated aero helmets show crisp specular reflections
 * even when the surrounding scene has no HDRI environment.
 * Returns `undefined` in headless Node test environments.
 */
export function getLensEnvMap(): THREE.CanvasTexture | undefined {
  if (typeof document === 'undefined') return undefined;
  if (cachedLensEnvMap) return cachedLensEnvMap;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;

  // Sky -> crisp bright horizon -> warm sunlit ground/asphalt reflection
  const grad = ctx.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0.0, '#1e4e8c');
  grad.addColorStop(0.28, '#6fb8f5');
  grad.addColorStop(0.46, '#f8fafc');
  grad.addColorStop(0.51, '#ffe8c2');
  grad.addColorStop(0.55, '#475569');
  grad.addColorStop(0.76, '#1e293b');
  grad.addColorStop(1.0, '#0f172a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 64);

  // Subtle sun disk & soft specular bands for natural curved-lens highlights
  ctx.save();
  ctx.globalAlpha = 0.72;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(38, 22, 16, 6, -0.18, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 0.42;
  ctx.beginPath();
  ctx.ellipse(94, 24, 18, 5, 0.14, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 0.25;
  ctx.fillStyle = '#bae6fd';
  ctx.fillRect(0, 29, 128, 3);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  cachedLensEnvMap = tex;
  return tex;
}
