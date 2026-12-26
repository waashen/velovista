import * as THREE from 'three';
import type { ApparelCatalogItem } from '../../types/ride';
import { buildSeparatedHeadGear } from './headAndHelmet';
import {
  buildCurvedTorsoGeometry,
  buildCyclistCalfGeometry,
  buildCyclistForearmGeometry,
  buildCyclistThighGeometry,
  buildCyclistUpperArmGeometry,
} from './meshPrimitives';
import type { CyclistMaterials } from './types';

export interface BodyArmRefs {
  side: -1 | 1;
  shoulderCap: THREE.Mesh;
  upper: THREE.Mesh;
  elbow: THREE.Mesh;
  forearm: THREE.Mesh;
  hand: THREE.Group;
}

export interface BodyLegRefs {
  side: -1 | 1;
  thigh: THREE.Mesh;
  knee: THREE.Mesh;
  calf: THREE.Mesh;
  foot: THREE.Group;
}

export interface CyclistBodyRefs {
  bodyGroup: THREE.Group;
  bodyTorsoGroup: THREE.Group;
  headAnchor: THREE.Group;
  headBodyGroup: THREE.Group;
  helmetGroup: THREE.Group;
  eyewearGroup: THREE.Group;
  arms: BodyArmRefs[];
  legs: BodyLegRefs[];
}

/** Builds a bare anatomical hand contoured to grip a brake hood. */
function buildBareHoodHand(side: -1 | 1, skinMat: THREE.Material): THREE.Group {
  const hand = new THREE.Group();
  hand.name = side === -1 ? 'handRight' : 'handLeft';

  const palm = new THREE.Mesh(new THREE.CapsuleGeometry(0.0145, 0.029, 6, 10), skinMat);
  palm.rotation.x = Math.PI / 2 - 0.15;
  palm.scale.set(0.86, 1, 1.12);

  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.022, 6, 8), skinMat);
  thumb.position.set(-side * 0.014, 0.008, 0.012);
  thumb.rotation.set(0.45, 0, side * 0.35);

  const fingers = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.028, 6, 8), skinMat);
  fingers.position.set(-side * 0.01, -0.011, 0.024);
  fingers.rotation.set(0.28, 0, side * 0.14);
  fingers.scale.set(0.82, 1, 1.15);

  hand.add(palm, thumb, fingers);
  return hand;
}

/**
 * Builds a bare anatomical foot pivoted directly on the pedal spindle `(0, 0, 0)`
 * so it nests cleanly (~4.5 mm clearance) inside the separate road shoe shell.
 */
function buildBareFoot(
  side: -1 | 1,
  skinMat: THREE.Material,
  castShadow: boolean,
): THREE.Group {
  const foot = new THREE.Group();
  foot.name = side === -1 ? 'footRight' : 'footLeft';

  const heel = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 10), skinMat);
  heel.scale.set(0.84, 1.0, 0.98);
  heel.position.set(0, 0.028, -0.104);
  heel.castShadow = castShadow;
  foot.add(heel);

  const midfoot = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.03, 0.108, 12), skinMat);
  midfoot.rotation.x = Math.PI / 2 - 0.08;
  midfoot.scale.set(0.92, 1, 0.68);
  midfoot.position.set(0, 0.024, -0.028);
  midfoot.castShadow = castShadow;
  foot.add(midfoot);

  const forefoot = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 10), skinMat);
  forefoot.scale.set(0.9, 0.54, 1.32);
  forefoot.position.set(0, 0.014, 0.04);
  forefoot.castShadow = castShadow;
  foot.add(forefoot);

  return foot;
}

/**
 * Builds the cyclist's standalone anatomical body (`cyclistBody`) containing
 * 100% skin/hair/body meshes only — completely separated from wearable apparel.
 * Note: `helmetGroup` and `eyewearGroup` are returned detached so `buildCyclistApparel`
 * owns them inside `apparel.root`.
 */
export function buildCyclistBody(
  role: 'player' | 'ghost' | 'ambient',
  materials: CyclistMaterials,
  apparel?: ApparelCatalogItem,
): CyclistBodyRefs {
  const { castShadow, skinMat } = materials;

  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'cyclistBody';

  // Torso pivots cleanly around the hip joint
  const bodyTorsoGroup = new THREE.Group();
  bodyTorsoGroup.name = 'bodyTorsoPivot';
  bodyGroup.add(bodyTorsoGroup);

  // Bare pelvis & glutes (inset ~5 mm inside bib shorts shell)
  const pelvisCore = new THREE.Mesh(new THREE.SphereGeometry(0.107, 16, 12), skinMat);
  pelvisCore.name = 'bodyPelvis';
  pelvisCore.scale.set(1.04, 0.77, 1.07);
  pelvisCore.position.set(0, 0.008, 0.01);
  pelvisCore.castShadow = castShadow;
  bodyTorsoGroup.add(pelvisCore);

  for (const s of [-1, 1]) {
    const glute = new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 10), skinMat);
    glute.name = s === -1 ? 'bodyGluteR' : 'bodyGluteL';
    glute.scale.set(0.92, 0.86, 1.0);
    glute.position.set(s * 0.05, 0.004, -0.018);
    glute.castShadow = castShadow;
    bodyTorsoGroup.add(glute);
  }

  // Pure anatomical arched torso (closed ends, NO jersey rear pockets)
  const bodyTorso = new THREE.Mesh(
    buildCurvedTorsoGeometry({
      sliceStart: 0,
      sliceEnd: 1,
      radialInflate: 0,
      closeEnds: true,
      includePockets: false,
    }),
    skinMat,
  );
  bodyTorso.name = 'bodyTorso';
  bodyTorso.castShadow = castShadow;
  bodyTorsoGroup.add(bodyTorso);

  // Head body (neck, sculpted face with vertex colors, ears, rear hair)
  const headGear = buildSeparatedHeadGear(role, materials, apparel);
  // Detach wearable helmet & eyewear so buildCyclistApparel owns them under apparel.root
  headGear.headAnchor.remove(headGear.helmetGroup);
  headGear.headAnchor.remove(headGear.eyewearGroup);
  bodyTorsoGroup.add(headGear.headAnchor);

  // Bare sculpted arms & hands
  const upperArmGeo = buildCyclistUpperArmGeometry(0, 0, 1, true);
  const forearmGeo = buildCyclistForearmGeometry(0);
  const arms: BodyArmRefs[] = [];

  for (const side of [-1, 1] as const) {
    const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.044, 14, 10), skinMat);
    shoulderCap.name = side === -1 ? 'bodyShoulderR' : 'bodyShoulderL';
    shoulderCap.scale.set(0.9, 0.94, 1.04);
    shoulderCap.castShadow = castShadow;

    const upper = new THREE.Mesh(upperArmGeo, skinMat);
    upper.name = side === -1 ? 'upperArmRight' : 'upperArmLeft';
    upper.castShadow = castShadow;

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 10), skinMat);
    elbow.name = side === -1 ? 'bodyElbowR' : 'bodyElbowL';

    const forearm = new THREE.Mesh(forearmGeo, skinMat);
    forearm.name = side === -1 ? 'forearmRight' : 'forearmLeft';
    forearm.castShadow = castShadow;

    const hand = buildBareHoodHand(side, skinMat);

    bodyGroup.add(shoulderCap, upper, elbow, forearm, hand);
    arms.push({ side, shoulderCap, upper, elbow, forearm, hand });
  }

  // Bare sculpted legs & feet
  const legs: BodyLegRefs[] = [];
  for (const side of [-1, 1] as const) {
    const thigh = new THREE.Mesh(buildCyclistThighGeometry(side, 0, 0, 1, true), skinMat);
    thigh.name = side === -1 ? 'thighRight' : 'thighLeft';
    thigh.castShadow = castShadow;

    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.047, 14, 12), skinMat);
    knee.name = side === -1 ? 'bodyKneeR' : 'bodyKneeL';
    knee.scale.set(0.9, 1.04, 1.12);

    const calf = new THREE.Mesh(buildCyclistCalfGeometry(side, 0, 0, 1, true), skinMat);
    calf.name = side === -1 ? 'calfRight' : 'calfLeft';
    calf.castShadow = castShadow;

    const foot = buildBareFoot(side, skinMat, castShadow);

    bodyGroup.add(thigh, knee, calf, foot);
    legs.push({ side, thigh, knee, calf, foot });
  }

  return {
    bodyGroup,
    bodyTorsoGroup,
    headAnchor: headGear.headAnchor,
    headBodyGroup: headGear.headBodyGroup,
    helmetGroup: headGear.helmetGroup,
    eyewearGroup: headGear.eyewearGroup,
    arms,
    legs,
  };
}
