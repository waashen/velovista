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
): { crankGroup: THREE.Group } {
  const { darkPartMat, rearCarbonMat, tailLightMat, spokeMat, castShadow } = materials;

  // Sculpted slim racing saddle shell + twin metallic rails + head clamp
  const saddleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.888, -0.345),
    new THREE.Vector3(0, 0.882, -0.255),
    new THREE.Vector3(0, 0.88, -0.155),
    new THREE.Vector3(0, 0.876, -0.115),
  ]);
  const saddleGeo = new THREE.TubeGeometry(saddleCurve, 14, 0.018, 10, false);
  saddleGeo.scale(3.6, 0.48, 1);
  const saddle = new THREE.Mesh(saddleGeo, darkPartMat);
  saddle.castShadow = castShadow;
  target.add(saddle);

  for (const s of [-1, 1]) {
    target.add(
      buildTubeSegment(
        new THREE.Vector3(s * 0.022, 0.862, -0.278),
        new THREE.Vector3(s * 0.022, 0.868, -0.205),
        0.0038,
        0.0038,
        spokeMat,
        6,
        false,
      ),
    );
  }
  const seatClamp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 0.04), darkPartMat);
  seatClamp.position.set(0, 0.865, -0.246);
  target.add(seatClamp);

  // Varia-style radar taillight on rear of seatpost
  const tailLight = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.036, 4, 8), tailLightMat);
  tailLight.position.set(0, 0.805, -0.264);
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

  // Flat-mount disc brake calipers (+X left rotor side)
  const frontCaliper = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.052, 0.036), darkPartMat);
  frontCaliper.position.set(0.048, 0.395, 0.48);
  target.add(frontCaliper);

  const rearCaliper = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.038, 0.048), darkPartMat);
  rearCaliper.position.set(0.048, 0.365, -0.445);
  target.add(rearCaliper);

  // Chain runs & compact rear derailleur (-X right drive side)
  const chainTopA = new THREE.Vector3(-0.046, vBB.y + 0.098, vBB.z);
  const chainTopB = new THREE.Vector3(-0.044, 0.34 + 0.044, -0.5);
  const chainBotA = new THREE.Vector3(-0.046, vBB.y - 0.096, vBB.z);
  const chainBotB = new THREE.Vector3(-0.046, 0.272, -0.515);
  target.add(
    buildTubeSegment(chainTopA, chainTopB, 0.0042, 0.0042, spokeMat, 6, false),
    buildTubeSegment(chainBotA, chainBotB, 0.0042, 0.0042, spokeMat, 6, false),
  );
  const rdBody = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.038, 0.032), darkPartMat);
  rdBody.position.set(-0.06, 0.312, -0.506);
  const rdCage = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.064, 0.024), darkPartMat);
  rdCage.position.set(-0.048, 0.285, -0.512);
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
  const crankArmGeo = new THREE.BoxGeometry(0.014, 0.172, 0.026);
  const pedalSpindleGeo = new THREE.BoxGeometry(0.075, 0.018, 0.05);

  const crankR = new THREE.Mesh(crankArmGeo, darkPartMat);
  crankR.position.set(-0.072, 0.086, 0); // straight UP at crankAngle = 0
  crankGroup.add(crankR);

  const pedalR = new THREE.Mesh(pedalSpindleGeo, spokeMat);
  pedalR.position.set(-0.115, 0.172, 0);
  crankGroup.add(pedalR);

  const crankL = new THREE.Mesh(crankArmGeo, darkPartMat);
  crankL.position.set(0.072, -0.086, 0); // straight DOWN at crankAngle = 0
  crankGroup.add(crankL);

  const pedalL = new THREE.Mesh(pedalSpindleGeo, spokeMat);
  pedalL.position.set(0.115, -0.172, 0);
  crankGroup.add(pedalL);

  return { crankGroup };
}
