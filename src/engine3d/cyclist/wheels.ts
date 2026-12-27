import * as THREE from 'three';
import type { WheelsetStyle } from '../../types/ride';
import { WHEEL_OUTER_RADIUS_M } from '../textures/tireTextures';

const TIRE_TUBE_RADIUS_M = 0.025;
const TIRE_TORUS_RADIUS_M = WHEEL_OUTER_RADIUS_M - TIRE_TUBE_RADIUS_M; // 0.314

const cachedSpokeBlurTextures: Partial<
  Record<'metallic' | 'carbon', THREE.CanvasTexture | undefined>
> = {};

/**
 * Generates a cached rotationally-symmetric radial motion-blur texture for high-RPM wheels.
 * Contains no discrete high-frequency spokes so it cannot wagon-wheel alias at 60 FPS.
 * Marked `userData.shared = true` so `disposeObject3D` never disposes the singleton cache.
 */
function getSpokeBlurTexture(
  variant: 'metallic' | 'carbon',
): THREE.CanvasTexture | undefined {
  if (variant in cachedSpokeBlurTextures) return cachedSpokeBlurTextures[variant];
  if (typeof document === 'undefined') {
    cachedSpokeBlurTextures[variant] = undefined;
    return undefined;
  }

  const size = 256;
  const half = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    cachedSpokeBlurTextures[variant] = undefined;
    return undefined;
  }

  ctx.clearRect(0, 0, size, size);

  // Soft concentric radial blur gradient (brightest mid-span, tapering toward hub & rim)
  const radGrad = ctx.createRadialGradient(half, half, half * 0.14, half, half, half);
  if (variant === 'carbon') {
    radGrad.addColorStop(0.0, 'rgba(30, 41, 59, 0.05)');
    radGrad.addColorStop(0.28, 'rgba(51, 65, 85, 0.55)');
    radGrad.addColorStop(0.75, 'rgba(30, 41, 59, 0.42)');
    radGrad.addColorStop(0.95, 'rgba(15, 23, 42, 0.18)');
    radGrad.addColorStop(1.0, 'rgba(15, 23, 42, 0.0)');
  } else {
    radGrad.addColorStop(0.0, 'rgba(203, 213, 225, 0.10)');
    radGrad.addColorStop(0.25, 'rgba(226, 232, 240, 0.58)');
    radGrad.addColorStop(0.68, 'rgba(203, 213, 225, 0.45)');
    radGrad.addColorStop(0.92, 'rgba(148, 163, 184, 0.24)');
    radGrad.addColorStop(1.0, 'rgba(148, 163, 184, 0.0)');
  }
  ctx.fillStyle = radGrad;
  ctx.beginPath();
  ctx.arc(half, half, half, 0, Math.PI * 2);
  ctx.fill();

  // Subtle low-frequency brushed sheen (2-fold symmetry, never aliases at cycling speeds)
  ctx.save();
  ctx.translate(half, half);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    const sheen = ctx.createLinearGradient(0, -half * 0.35, 0, half * 0.35);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.0)');
    sheen.addColorStop(0.5, variant === 'carbon' ? 'rgba(148, 163, 184, 0.18)' : 'rgba(255, 255, 255, 0.22)');
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(half * 0.14, -half * 0.35, half * 0.84, half * 0.7);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  cachedSpokeBlurTextures[variant] = tex;
  return tex;
}

/**
 * Builds an articulated 3D road wheel supporting shallow climbing, staggered SES 4.5,
 * carbon tri-spoke, and 60mm deep-section aero profiles with speed-based spoke motion blur.
 */
export function buildAeroWheel(
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  accentRimMat: THREE.Material,
  spokeMat: THREE.Material,
  hubMat: THREE.Material,
  isRear: boolean,
  castShadow: boolean,
  name: string,
  wheelStyle: WheelsetStyle = 'deep60',
): THREE.Group {
  const g = new THREE.Group();
  g.name = name;

  // Dedicated per-wheel spoke material so fading spokes never fades shared rotor/cassette/valve
  const isTriSpoke = wheelStyle === 'trispoke';
  const dynamicSpokeMat = (isTriSpoke ? rimMat : spokeMat).clone();
  dynamicSpokeMat.transparent = true;
  dynamicSpokeMat.opacity = 1;
  dynamicSpokeMat.depthWrite = true;

  const spokeGroup = new THREE.Group();
  spokeGroup.name = 'wheelSpokes';
  g.add(spokeGroup);

  // Tire in (Y, Z) plane: rotate torus around Y by 90 deg
  const tireGeo = new THREE.TorusGeometry(TIRE_TORUS_RADIUS_M, TIRE_TUBE_RADIUS_M, 14, 44);
  tireGeo.rotateY(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = castShadow;
  g.add(tire);

  let blurOuterR = 0.256;

  if (wheelStyle === 'shallow32') {
    blurOuterR = 0.284;
    // Shallow 32mm lightweight climbing rim + 7 twin-paired spokes
    const rimGeo = new THREE.TorusGeometry(0.294, 0.014, 10, 44);
    rimGeo.rotateY(Math.PI / 2);
    rimGeo.scale(0.55, 1, 1);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.castShadow = castShadow;
    g.add(rim);

    // Single prominent high-contrast revolution-counter decal so exact 360° turns are easy to count
    const markerGroup = new THREE.Group();
    markerGroup.name = 'revolutionMarkerDecal';

    const decalGeo = new THREE.TorusGeometry(0.294, 0.0195, 10, 20, Math.PI * 0.52);
    decalGeo.rotateY(Math.PI / 2);
    decalGeo.scale(0.82, 1, 1);
    const decalWrap = new THREE.Mesh(decalGeo, accentRimMat);
    // Align midpoint of [0, 0.52π] arc onto +Y (top, opposite bottom contact patch at wheelAngle = 0)
    decalWrap.rotation.x = Math.PI * 0.24;
    markerGroup.add(decalWrap);

    const sectorGeo = new THREE.RingGeometry(0.232, 0.304, 18, 1, Math.PI * 0.5 - 0.42, 0.84);
    sectorGeo.rotateY(Math.PI / 2);
    const sectorMat = accentRimMat.clone();
    sectorMat.side = THREE.DoubleSide;
    for (const sx of [-0.011, 0.011]) {
      const sector = new THREE.Mesh(sectorGeo, sectorMat);
      sector.position.x = sx;
      markerGroup.add(sector);
    }
    g.add(markerGroup);

    const spokeGeo = new THREE.CylinderGeometry(0.0028, 0.0028, 0.292, 5);
    for (let i = 0; i < 7; i++) {
      const baseAngle = (i / 7) * Math.PI * 2;
      for (const pairOff of [-0.04, 0.04]) {
        const a = baseAngle + pairOff;
        const spoke = new THREE.Mesh(spokeGeo, dynamicSpokeMat);
        spoke.position.set(0, Math.cos(a) * 0.146, Math.sin(a) * 0.146);
        spoke.rotation.x = a;
        spokeGroup.add(spoke);
      }
    }
  } else if (wheelStyle === 'ses45') {
    // ENVE SES 4.5 staggered depth: 50mm front / 56mm rear + dual decals + 6 twin-paired spokes
    const rimR = isRear ? 0.28 : 0.284;
    const rimTube = isRear ? 0.025 : 0.022;
    blurOuterR = isRear ? 0.258 : 0.264;
    const rimGeo = new THREE.TorusGeometry(rimR, rimTube, 12, 44);
    rimGeo.rotateY(Math.PI / 2);
    rimGeo.scale(0.44, 1, 1);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.castShadow = castShadow;
    g.add(rim);

    const decalGeo = new THREE.TorusGeometry(rimR, rimTube + 0.0022, 10, 16, Math.PI * 0.4);
    decalGeo.rotateY(Math.PI / 2);
    decalGeo.scale(0.48, 1, 1);
    for (let d = 0; d < 2; d++) {
      const decal = new THREE.Mesh(decalGeo, accentRimMat);
      decal.rotation.x = d * Math.PI;
      g.add(decal);
    }

    const spokeLen = rimR - 0.006;
    const spokeGeo = new THREE.CylinderGeometry(0.0032, 0.0032, spokeLen, 5);
    for (let i = 0; i < 6; i++) {
      const baseAngle = (i / 6) * Math.PI * 2;
      for (const pairOff of [-0.042, 0.042]) {
        const a = baseAngle + pairOff;
        const spoke = new THREE.Mesh(spokeGeo, dynamicSpokeMat);
        spoke.position.set(0, Math.cos(a) * (spokeLen * 0.5), Math.sin(a) * (spokeLen * 0.5));
        spoke.rotation.x = a;
        spokeGroup.add(spoke);
      }
    }
  } else if (wheelStyle === 'trispoke') {
    blurOuterR = 0.256;
    // Deep aero rim + 3 sculpted carbon aero blades (120° apart)
    const rimGeo = new THREE.TorusGeometry(0.278, 0.026, 12, 44);
    rimGeo.rotateY(Math.PI / 2);
    rimGeo.scale(0.45, 1, 1);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.castShadow = castShadow;
    g.add(rim);

    const decalGeo = new THREE.TorusGeometry(0.278, 0.0285, 10, 16, Math.PI * 0.38);
    decalGeo.rotateY(Math.PI / 2);
    decalGeo.scale(0.49, 1, 1);
    for (let d = 0; d < 3; d++) {
      const decal = new THREE.Mesh(decalGeo, accentRimMat);
      decal.rotation.x = (d / 3) * Math.PI * 2;
      g.add(decal);
    }

    const bladeGeo = new THREE.BoxGeometry(0.012, 0.285, 0.052);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const blade = new THREE.Mesh(bladeGeo, dynamicSpokeMat);
      blade.position.set(0, Math.cos(a) * 0.142, Math.sin(a) * 0.142);
      blade.rotation.x = a;
      blade.castShadow = castShadow;
      spokeGroup.add(blade);
    }
  } else {
    blurOuterR = 0.256;
    // Default 60mm deep-section aero carbon rim + dual 72° rim graphics + 5 twin-paired spokes
    const rimGeo = new THREE.TorusGeometry(0.278, 0.026, 12, 44);
    rimGeo.rotateY(Math.PI / 2);
    rimGeo.scale(0.42, 1, 1);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.castShadow = castShadow;
    g.add(rim);

    const decalArc = Math.PI * 0.4;
    const decalGeo = new THREE.TorusGeometry(0.278, 0.0285, 10, 16, decalArc);
    decalGeo.rotateY(Math.PI / 2);
    decalGeo.scale(0.46, 1, 1);
    for (let d = 0; d < 2; d++) {
      const decal = new THREE.Mesh(decalGeo, accentRimMat);
      decal.rotation.x = d * Math.PI;
      g.add(decal);
    }

    const spokeGeo = new THREE.CylinderGeometry(0.0038, 0.0038, 0.275, 5);
    for (let i = 0; i < 5; i++) {
      const baseAngle = (i / 5) * Math.PI * 2;
      for (const pairOff of [-0.05, 0.05]) {
        const a = baseAngle + pairOff;
        const spoke = new THREE.Mesh(spokeGeo, dynamicSpokeMat);
        spoke.position.set(0, Math.cos(a) * 0.138, Math.sin(a) * 0.138);
        spoke.rotation.x = a;
        spokeGroup.add(spoke);
      }
    }
  }

  // Translucent radial motion-blur spoke disc (fades in smoothly above ~150 RPM)
  const blurGeo = new THREE.RingGeometry(0.032, blurOuterR, 40);
  blurGeo.rotateY(Math.PI / 2);
  const blurTex = getSpokeBlurTexture(isTriSpoke ? 'carbon' : 'metallic');
  const blurMat = new THREE.MeshStandardMaterial({
    color: isTriSpoke ? 0x1e293b : 0xcbd5e1,
    ...(blurTex ? { map: blurTex } : {}),
    transparent: true,
    opacity: 0,
    roughness: 0.35,
    metalness: isTriSpoke ? 0.25 : 0.65,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const spokeBlurDisc = new THREE.Mesh(blurGeo, blurMat);
  spokeBlurDisc.name = 'spokeBlurDisc';
  spokeBlurDisc.visible = false;
  g.add(spokeBlurDisc);

  g.userData.setWheelBlur = (blurFactor: number) => {
    const b = Math.max(0, Math.min(1, blurFactor));
    if (isTriSpoke) {
      const spokeOp = Math.max(0.25, 1 - b * 0.65);
      dynamicSpokeMat.opacity = spokeOp;
      dynamicSpokeMat.depthWrite = spokeOp > 0.85;
      spokeGroup.visible = true;
      blurMat.opacity = b * 0.3;
      spokeBlurDisc.visible = b > 0.05;
    } else {
      const spokeOp = Math.max(0, 1 - b * 1.08);
      dynamicSpokeMat.opacity = spokeOp;
      dynamicSpokeMat.depthWrite = spokeOp > 0.85;
      spokeGroup.visible = spokeOp > 0.02;
      blurMat.opacity = b * 0.36;
      spokeBlurDisc.visible = b > 0.02;
    }
  };

  // Prominent silver Presta valve stem
  const valveGeo = new THREE.CylinderGeometry(0.0035, 0.0035, 0.055, 6);
  const valve = new THREE.Mesh(valveGeo, spokeMat);
  valve.position.set(0, 0.235, 0);
  g.add(valve);

  // Hub
  const hubGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.095, 12);
  hubGeo.rotateZ(Math.PI / 2);
  g.add(new THREE.Mesh(hubGeo, hubMat));

  // Left disc brake rotor (+X is physical left side when facing +Z)
  const rotorGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.004, 18);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, spokeMat);
  rotor.position.x = 0.048;
  g.add(rotor);

  // Right rear cassette (-X is physical right drive side when facing +Z)
  if (isRear) {
    const cassGeo = new THREE.CylinderGeometry(0.03, 0.056, 0.028, 16);
    cassGeo.rotateZ(Math.PI / 2);
    const cass = new THREE.Mesh(cassGeo, spokeMat);
    cass.position.x = -0.042;
    g.add(cass);
  }

  return g;
}
