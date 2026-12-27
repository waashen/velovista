import * as THREE from 'three';
import { WHEEL_700C_OUTER_RADIUS_M } from '../../services/physicsEngine';

/** Exact outer rolling radius of the 3D 700×28c road wheel (622mm BSD + 2×28mm tire = 0.339m). */
export const WHEEL_OUTER_RADIUS_M = WHEEL_700C_OUTER_RADIUS_M;

const cachedTireTextures: Partial<Record<'black' | 'tan', THREE.CanvasTexture | undefined>> = {};

/**
 * Generates an anti-strobe slick tire texture with two wide 180°-opposed hot-patch
 * sidewall bands so 1:1 rolling speed reads forward without 60fps wagon-wheel aliasing.
 *
 * Returns `undefined` in non-DOM environments (e.g., Node Vitest tests).
 * Cached textures are marked `userData.shared = true` so `disposeObject3D` skips them.
 */
export function getWheelTireTexture(
  variant: 'black' | 'tan' = 'black',
): THREE.CanvasTexture | undefined {
  if (variant in cachedTireTextures) return cachedTireTextures[variant];
  if (typeof document === 'undefined') {
    cachedTireTextures[variant] = undefined;
    return undefined;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    cachedTireTextures[variant] = undefined;
    return undefined;
  }

  // Dark vulcanized racing rubber base
  ctx.fillStyle = '#11161f';
  ctx.fillRect(0, 0, 256, 64);

  // Subtle longitudinal slick shoulder grooves (no high-freq circumferential strobing)
  ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.fillRect(0, 22, 256, 2);
  ctx.fillRect(0, 40, 256, 2);

  // Classic cotton tan sidewalls for climbing / pro wheelsets
  if (variant === 'tan') {
    ctx.fillStyle = '#d4a373';
    ctx.fillRect(0, 0, 256, 15);
    ctx.fillRect(0, 49, 256, 15);
    ctx.fillStyle = '#b07d4f';
    ctx.fillRect(0, 14, 256, 2);
    ctx.fillRect(0, 48, 256, 2);
  }

  // Two wide (56px ≈ 79° arc, 180° period) sidewall hot-patch bands to match real ground speed
  for (const patchX of [20, 148]) {
    ctx.fillStyle = variant === 'tan' ? '#111827' : '#f8fafc';
    ctx.fillRect(patchX, 3, 38, 10);
    ctx.fillRect(patchX, 51, 38, 10);
    ctx.fillStyle = variant === 'tan' ? '#fbbf24' : '#38bdf8';
    ctx.fillRect(patchX + 38, 3, 18, 10);
    ctx.fillRect(patchX + 38, 51, 18, 10);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  cachedTireTextures[variant] = tex;
  return tex;
}
