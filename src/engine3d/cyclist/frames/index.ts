import * as THREE from 'three';
import type { BikeCatalogItem, BikeFrameStyle } from '../../../types/ride';
import { buildTubeSegment } from '../meshPrimitives';
import type { CyclistMaterials } from '../types';
import { buildColnagoY1rsFrame } from './colnagoY1rsFrame';
import { buildAeroFrame, buildClimberFrame, buildTronFrame } from './standardFrames';

export interface FrameAnchors {
  vBB: THREE.Vector3;
  vSeatCluster: THREE.Vector3;
  vSeatTop: THREE.Vector3;
  vHeadTop: THREE.Vector3;
  vHeadBot: THREE.Vector3;
  vStemTip: THREE.Vector3;
  vRearAxleL: THREE.Vector3;
  vRearAxleR: THREE.Vector3;
  vFrontAxleL: THREE.Vector3;
  vFrontAxleR: THREE.Vector3;
  barHalfWidthM?: number;
  barReachM?: number;
  barDropM?: number;
  saddleY?: number;
  saddleZ?: number;
  deltaStackM?: number;
  deltaReachM?: number;
  deltaStemM?: number;
  deltaFrontCenterM?: number;
}

export interface FrameBuilderContext {
  target: THREE.Group;
  bike?: BikeCatalogItem;
  materials: CyclistMaterials;
  anchors: FrameAnchors;
}

export type FrameBuilder = (ctx: FrameBuilderContext) => void;

export const FRAME_BUILDERS: Record<BikeFrameStyle, FrameBuilder> = {
  aero: buildAeroFrame,
  climber: buildClimberFrame,
  tron: buildTronFrame,
  y1rs: buildColnagoY1rsFrame,
};

/**
 * Builds a sculpted pro road racing saddle shell authored around local `y = 0`
 * (`z ∈ [-0.362, -0.098]`, 264 mm long, 142 mm rear sit-bone wing tapering via
 * smooth S-curve to a 40 mm nose, subtle rear tail kick, central relief channel).
 */
function buildRacingSaddleGeometry(): THREE.BufferGeometry {
  const slices = 22;
  const radialSegs = 20;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const zMin = -0.362;
  const zMax = -0.098;

  const sampleProfile = (t: number, theta: number): [number, number, number] => {
    const z = zMin + (zMax - zMin) * t;
    // Rounded end caps at rear tail & nose tip without collapsing to zero
    const endRound = Math.pow(Math.max(0.08, Math.sin(t * Math.PI)), 0.22);
    // Smooth S-curve width: wide 142mm rear wing (t=0.20) -> 40mm nose (t=0.72..1.0)
    const wingBlend = Math.exp(-Math.pow((t - 0.2) / 0.22, 2));
    const noseRamp = 1 - Math.max(0, Math.min(1, (t - 0.16) / 0.54));
    const halfX = (0.02 + 0.048 * noseRamp * noseRamp + 0.016 * wingBlend) * endRound;

    // Subtle upward tail kick & supportive center cradle
    const tailKick = Math.pow(Math.max(0, 1 - t / 0.18), 1.8) * 0.013;
    const noseDip = Math.pow(Math.max(0, (t - 0.72) / 0.28), 1.6) * -0.004;
    const baseY = tailKick + noseDip;

    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const halfThick = (0.0068 + 0.003 * wingBlend) * endRound;

    let yOff = sinT * halfThick;
    // Ergonomic central pressure-relief channel along the top deck
    if (sinT > 0.15 && t > 0.2 && t < 0.74) {
      const chEnv = Math.sin(((t - 0.2) / 0.54) * Math.PI);
      const chCenter = Math.exp(-Math.pow(cosT / 0.26, 2));
      yOff -= chEnv * chCenter * sinT * 0.0045;
    }

    return [cosT * halfX, baseY + yOff, z];
  };

  for (let i = 0; i <= slices; i++) {
    const t = i / slices;
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const [vx, vy, vz] = sampleProfile(t, theta);
      positions.push(vx, vy, vz);
      uvs.push(u, t);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < slices; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      // Outward CCW winding: at theta=0 (+X), (b - a) x (c - a) = (+Y) x (+Z) = +X
      indices.push(a, b, c, b, d, c);
    }
  }

  // Rear cap (outward normal -Z)
  const rearIdx = positions.length / 3;
  positions.push(0, 0.013, zMin);
  uvs.push(0.5, 0.5);
  const rearRing = positions.length / 3;
  for (let j = 0; j <= radialSegs; j++) {
    const [vx, vy, vz] = sampleProfile(0, (j / radialSegs) * Math.PI * 2);
    positions.push(vx, vy, vz);
    uvs.push(0.5, 0.5);
  }
  for (let j = 0; j < radialSegs; j++) {
    indices.push(rearIdx, rearRing + j + 1, rearRing + j);
  }

  // Nose cap (outward normal +Z)
  const noseIdx = positions.length / 3;
  positions.push(0, -0.004, zMax);
  uvs.push(0.5, 0.5);
  const noseRing = positions.length / 3;
  for (let j = 0; j <= radialSegs; j++) {
    const [vx, vy, vz] = sampleProfile(1, (j / radialSegs) * Math.PI * 2);
    positions.push(vx, vy, vz);
    uvs.push(0.5, 0.5);
  }
  for (let j = 0; j < radialSegs; j++) {
    indices.push(noseIdx, noseRing + j, noseRing + j + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Adds shared bike cockpit, drivetrain, and brake components:
 * sculpted racing saddle + rails, Varia radar taillight, aligned bottle cage
 * (skipped for 'y1rs' which mounts its integrated Elite aero bottle),
 * crankset + chainrings + chain runs + rear derailleur, and flat-mount brake calipers.
 */
export function buildFrameCockpit(
  target: THREE.Group,
  materials: CyclistMaterials,
  vBB: THREE.Vector3,
  frameStyle: BikeFrameStyle = 'aero',
  anchors?: FrameAnchors,
  crankLengthM: number = 0.172,
  saddleCompY: number = 0,
): { crankGroup: THREE.Group; pedalR: THREE.Mesh; pedalL: THREE.Mesh } {
  const { isHolo, darkPartMat, rearCarbonMat, tailLightMat, spokeMat, castShadow } = materials;

  // Sculpted pro racing saddle placed properly atop the seatpost (synced with style saddleCompY)
  const saddleMat = isHolo
    ? darkPartMat
    : new THREE.MeshStandardMaterial({
        color: 0x1e2636,
        roughness: 0.52,
        metalness: 0.16,
      });
  const saddleBaseY = anchors?.saddleY ?? 0.962 + saddleCompY;
  const saddleBaseZ = anchors?.saddleZ ?? -0.029;
  const saddle = new THREE.Mesh(buildRacingSaddleGeometry(), saddleMat);
  saddle.name = 'bikeSaddle';
  saddle.position.set(0, saddleBaseY, saddleBaseZ);
  saddle.castShadow = castShadow;
  target.add(saddle);

  for (const s of [-1, 1]) {
    target.add(
      buildTubeSegment(
        new THREE.Vector3(s * 0.022, saddleBaseY - 0.01, -0.305 + saddleBaseZ),
        new THREE.Vector3(s * 0.022, saddleBaseY - 0.02, -0.18 + saddleBaseZ),
        0.0038,
        0.0038,
        spokeMat,
        6,
        false,
      ),
    );
  }
  const seatClamp = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.022, 0.044), darkPartMat);
  seatClamp.position.set(0, saddleBaseY - 0.018, -0.249 + saddleBaseZ);
  target.add(seatClamp);

  // Varia-style radar taillight on rear of seatpost
  const tailLight = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.036, 4, 8), tailLightMat);
  tailLight.position.set(0, (anchors?.vSeatCluster.y ?? 0.768) + 0.08, (anchors?.vSeatCluster.z ?? -0.228) - 0.042);
  target.add(tailLight);

  // Standard aligned bottle & dark carbon cage (Y1Rs mounts its own flush Elite aero bottle)
  if (frameStyle !== 'y1rs' && anchors) {
    const dtA = new THREE.Vector3().lerpVectors(vBB, anchors.vHeadBot, 0.25);
    const dtB = new THREE.Vector3().lerpVectors(vBB, anchors.vHeadBot, 0.62);
    const dir = new THREE.Vector3().subVectors(dtB, dtA).normalize();
    const perp = new THREE.Vector3(0, dir.z, -dir.y).normalize();
    if (perp.y < 0) perp.negate();
    const bottleA = dtA.clone().addScaledVector(perp, 0.042);
    const bottleB = dtB.clone().addScaledVector(perp, 0.042);
    const cageA = dtA.clone().addScaledVector(perp, 0.024);
    const cageB = dtB.clone().addScaledVector(perp, 0.024);
    target.add(
      buildTubeSegment(cageA, cageB, 0.026, 0.024, rearCarbonMat, 8, false),
      buildTubeSegment(bottleA, bottleB, 0.034, 0.031, darkPartMat, 12, castShadow),
    );
  }

  const rearAxleZ = anchors?.vRearAxleL.z ?? -0.482;
  const frontAxleZ = anchors?.vFrontAxleL.z ?? 0.496;

  // Flat-mount disc brake calipers (+X left rotor side)
  const frontCaliper = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.052, 0.036), darkPartMat);
  frontCaliper.position.set(0.048, 0.395, frontAxleZ - 0.03);
  target.add(frontCaliper);

  const rearCaliper = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.038, 0.048), darkPartMat);
  rearCaliper.position.set(0.048, 0.365, rearAxleZ + 0.055);
  target.add(rearCaliper);

  // Chain runs & compact rear derailleur (-X right drive side)
  const chainTopA = new THREE.Vector3(-0.046, vBB.y + 0.098, vBB.z);
  const chainTopB = new THREE.Vector3(-0.044, 0.34 + 0.044, rearAxleZ);
  const chainBotA = new THREE.Vector3(-0.046, vBB.y - 0.096, vBB.z);
  const chainBotB = new THREE.Vector3(-0.046, 0.272, rearAxleZ - 0.015);
  target.add(
    buildTubeSegment(chainTopA, chainTopB, 0.0042, 0.0042, spokeMat, 6, false),
    buildTubeSegment(chainBotA, chainBotB, 0.0042, 0.0042, spokeMat, 6, false),
  );
  const rdBody = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.038, 0.032), darkPartMat);
  rdBody.position.set(-0.06, 0.312, rearAxleZ - 0.006);
  const rdCage = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.064, 0.024), darkPartMat);
  rdCage.position.set(-0.048, 0.285, rearAxleZ - 0.012);
  target.add(rdBody, rdCage);

  // Crankset group (-X is physical right drive side when facing +Z)
  const crankGroup = new THREE.Group();
  crankGroup.position.copy(vBB);
  target.add(crankGroup);

  const outerRingGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.007, 28);
  outerRingGeo.rotateZ(Math.PI / 2);
  const outerRing = new THREE.Mesh(outerRingGeo, darkPartMat);
  outerRing.position.x = -0.048;
  crankGroup.add(outerRing);

  const innerRingGeo = new THREE.CylinderGeometry(0.076, 0.076, 0.006, 22);
  innerRingGeo.rotateZ(Math.PI / 2);
  const innerRing = new THREE.Mesh(innerRingGeo, spokeMat);
  innerRing.position.x = -0.041;
  crankGroup.add(innerRing);

  // Crank arms aligned along Y so crankGroup.rotation.x moves top (+Y) forward (+Z) then DOWN (-Y)
  const crankArmGeo = new THREE.BoxGeometry(0.014, crankLengthM, 0.026);
  const pedalSpindleGeo = new THREE.BoxGeometry(0.075, 0.018, 0.05);

  const crankR = new THREE.Mesh(crankArmGeo, darkPartMat);
  crankR.position.set(-0.072, crankLengthM * 0.5, 0); // straight UP at crankAngle = 0
  crankGroup.add(crankR);

  const pedalR = new THREE.Mesh(pedalSpindleGeo, spokeMat);
  pedalR.name = 'pedalRight';
  pedalR.position.set(-0.115, crankLengthM, 0);
  crankGroup.add(pedalR);

  const crankL = new THREE.Mesh(crankArmGeo, darkPartMat);
  crankL.position.set(0.072, -crankLengthM * 0.5, 0); // straight DOWN at crankAngle = 0
  crankGroup.add(crankL);

  const pedalL = new THREE.Mesh(pedalSpindleGeo, spokeMat);
  pedalL.name = 'pedalLeft';
  pedalL.position.set(0.115, -crankLengthM, 0);
  crankGroup.add(pedalL);

  return { crankGroup, pedalR, pedalL };
}
