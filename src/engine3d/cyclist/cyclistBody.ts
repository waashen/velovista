import * as THREE from 'three';
import type { ApparelCatalogItem } from '../../types/ride';
import { buildSeparatedHeadGear } from './headAndHelmet';
import {
  buildAnatomicalFootGeometry,
  buildCurvedTorsoGeometry,
  buildCyclistCalfGeometry,
  buildCyclistClavicleGeometry,
  buildCyclistDeltoidCapGeometry,
  buildCyclistForearmGeometry,
  buildCyclistPelvisGeometry,
  buildCyclistScapulaGeometry,
  buildCyclistThighGeometry,
  buildCyclistUpperArmGeometry,
  createSpineRig,
  type SpineRig,
} from './meshPrimitives';
import type { CyclistMaterials } from './types';

export interface BodyArmRefs {
  side: -1 | 1;
  clavicle: THREE.Mesh;
  scapula: THREE.Mesh;
  shoulderCap: THREE.Mesh;
  upper: THREE.Mesh;
  elbow: THREE.Mesh;
  forearm: THREE.Mesh;
  wrist: THREE.Mesh;
  hand: THREE.Group;
}

export interface BodyLegRefs {
  side: -1 | 1;
  thigh: THREE.Mesh;
  knee: THREE.Mesh;
  calf: THREE.Mesh;
  ankle: THREE.Mesh;
  foot: THREE.Group;
}

export interface CyclistBodyRefs {
  bodyGroup: THREE.Group;
  bodyTorsoGroup: THREE.Group;
  bodyTorso: THREE.SkinnedMesh;
  spineRig: SpineRig;
  headAnchor: THREE.Group;
  headBodyGroup: THREE.Group;
  neckMesh: THREE.Mesh;
  neckBaseJoint: THREE.Mesh;
  helmetGroup: THREE.Group;
  eyewearGroup: THREE.Group;
  arms: BodyArmRefs[];
  legs: BodyLegRefs[];
}

/**
 * Builds an articulated adult bare hand contoured to rest ON TOP of the STI brake hood
 * with wrist bridge, broad metacarpal palm (~8.2 cm wide), 4 distinct bare fingers
 * curling downward around the front of the hood/brake lever, and opposable bare thumb.
 */
function buildBareHoodHand(side: -1 | 1, skinMat: THREE.Material, castShadow: boolean): THREE.Group {
  const hand = new THREE.Group();
  hand.name = side === -1 ? 'handRight' : 'handLeft';

  // Broad rounded metacarpal palm resting across top/ramp of hood (wrist joint is separate)
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.016, 0.046), skinMat);
  palm.name = side === -1 ? 'palmRight' : 'palmLeft';
  palm.position.set(0, 0.002, 0.004);
  palm.castShadow = castShadow;
  hand.add(palm);

  // 4 distinct articulated bare fingers (index -> little from inboard to outboard)
  const fingerSpecs: Array<{ name: string; lenProx: number; lenDist: number; r: number; t: number }> = [
    { name: 'index', lenProx: 0.024, lenDist: 0.022, r: 0.0056, t: -0.78 },
    { name: 'middle', lenProx: 0.027, lenDist: 0.024, r: 0.0058, t: -0.26 },
    { name: 'ring', lenProx: 0.025, lenDist: 0.022, r: 0.0054, t: 0.26 },
    { name: 'little', lenProx: 0.02, lenDist: 0.018, r: 0.0046, t: 0.78 },
  ];

  for (const spec of fingerSpecs) {
    // Inboard is -side (toward bike centerline x=0)
    const fx = -side * (-spec.t) * 0.0185;
    const fingerGroup = new THREE.Group();
    fingerGroup.name = `${spec.name}${side === -1 ? 'R' : 'L'}`;
    fingerGroup.position.set(fx, 0.002, 0.027);

    // Proximal phalanx extending forward over the top edge of the hood
    const prox = new THREE.Mesh(
      new THREE.CapsuleGeometry(spec.r, spec.lenProx, 5, 8),
      skinMat,
    );
    prox.rotation.x = Math.PI / 2 + 0.14;
    prox.position.set(0, -0.001, spec.lenProx * 0.5);
    prox.castShadow = castShadow;

    // Curled middle/distal phalanx wrapping downward around the hood front / lever
    const dist = new THREE.Mesh(
      new THREE.CapsuleGeometry(spec.r * 0.88, spec.lenDist, 5, 8),
      skinMat,
    );
    dist.rotation.x = 0.28;
    dist.position.set(
      -side * 0.002,
      -0.005 - spec.lenDist * 0.48,
      spec.lenProx + 0.005,
    );
    dist.castShadow = castShadow;

    fingerGroup.add(prox, dist);
    hand.add(fingerGroup);
  }

  // Articulated opposable bare thumb hooking inboard around the inner hood horn
  const thumbGroup = new THREE.Group();
  thumbGroup.name = side === -1 ? 'thumbR' : 'thumbL';
  thumbGroup.position.set(-side * 0.021, 0.001, 0.002);

  const thumbMeta = new THREE.Mesh(new THREE.CapsuleGeometry(0.0066, 0.022, 5, 8), skinMat);
  thumbMeta.rotation.set(Math.PI / 2 - 0.12, 0, side * 0.72);
  thumbMeta.position.set(-side * 0.01, -0.002, 0.011);

  const thumbDist = new THREE.Mesh(new THREE.CapsuleGeometry(0.0058, 0.018, 5, 8), skinMat);
  thumbDist.rotation.set(0.42, 0, side * 0.22);
  thumbDist.position.set(-side * 0.019, -0.011, 0.024);

  thumbGroup.add(thumbMeta, thumbDist);
  hand.add(thumbGroup);

  return hand;
}

/**
 * Builds a single sculpted 260 mm bare anatomical foot pivoted directly on the
 * metatarsal ball-of-foot cleat axis `(0, 0, 0)` with ankle at `(0, 0.068, -0.136)`.
 */
function buildBareFoot(
  side: -1 | 1,
  sculptedSkinMat: THREE.Material,
  castShadow: boolean,
): THREE.Group {
  const foot = new THREE.Group();
  foot.name = side === -1 ? 'footRight' : 'footLeft';

  const footMesh = new THREE.Mesh(buildAnatomicalFootGeometry(side), sculptedSkinMat);
  footMesh.name = side === -1 ? 'footMeshRight' : 'footMeshLeft';
  footMesh.castShadow = castShadow;
  foot.add(footMesh);

  return foot;
}

/**
 * Builds the cyclist's standalone anatomical body (`cyclistBody`) containing
 * 100% skin/hair/body meshes only — completely separated from wearable apparel.
 * Parametric meshes use `sculptedSkinMat` (`vertexColors: true`) while primitive
 * joints/hands/feet use plain `skinMat` (`vertexColors: false`).
 */
export function buildCyclistBody(
  role: 'player' | 'ghost' | 'ambient',
  materials: CyclistMaterials,
  apparel?: ApparelCatalogItem,
): CyclistBodyRefs {
  const { castShadow, skinMat, sculptedSkinMat } = materials;

  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'cyclistBody';

  // Torso pivots cleanly around the hip joint
  const bodyTorsoGroup = new THREE.Group();
  bodyTorsoGroup.name = 'bodyTorsoPivot';
  bodyGroup.add(bodyTorsoGroup);

  // Sculpted anatomical pelvis & ischial-pubic cradle (centered on Mid-HJC, floor clears saddle)
  const pelvisCore = new THREE.Mesh(buildCyclistPelvisGeometry(0), sculptedSkinMat);
  pelvisCore.name = 'bodyPelvis';
  pelvisCore.castShadow = castShadow;
  bodyTorsoGroup.add(pelvisCore);

  for (const s of [-1, 1]) {
    const glute = new THREE.Mesh(new THREE.SphereGeometry(0.054, 12, 10), skinMat);
    glute.name = s === -1 ? 'bodyGluteR' : 'bodyGluteL';
    glute.scale.set(0.94, 0.72, 0.96);
    glute.position.set(s * 0.06, 0.018, -0.03);
    glute.castShadow = castShadow;
    bodyTorsoGroup.add(glute);
  }

  // Pure anatomical arched torso skinned across 3-bone spine (Pelvis -> Lumbar -> Thoracic)
  const spineRig = createSpineRig('body');
  bodyTorsoGroup.add(spineRig.pelvisBone);

  const bodyTorso = new THREE.SkinnedMesh(
    buildCurvedTorsoGeometry({
      sliceStart: 0,
      sliceEnd: 1,
      radialInflate: 0,
      closeEnds: true,
      includePockets: false,
    }),
    sculptedSkinMat,
  );
  bodyTorso.name = 'bodyTorso';
  bodyTorso.castShadow = castShadow;
  bodyTorso.frustumCulled = false;
  bodyTorsoGroup.add(bodyTorso);
  bodyTorso.bind(spineRig.skeleton);

  // Articulated cervical neck + head body mounted directly in rider/body space
  // so the neck bends cleanly from C7/T1 collar base to occiput without clipping
  const headGear = buildSeparatedHeadGear(role, materials, apparel);
  headGear.headAnchor.remove(headGear.helmetGroup);
  headGear.headAnchor.remove(headGear.eyewearGroup);
  bodyGroup.add(headGear.neckBaseJoint, headGear.neckMesh, headGear.headAnchor);

  // Bare sculpted arms with S-clavicle, gliding scapula, acromial-deltoid cap & 5-digit hands
  const upperArmGeo = buildCyclistUpperArmGeometry(0, -0.1, 1, true);
  const forearmGeo = buildCyclistForearmGeometry(0);
  const arms: BodyArmRefs[] = [];

  for (const side of [-1, 1] as const) {
    const clavicle = new THREE.Mesh(buildCyclistClavicleGeometry(side, 0), sculptedSkinMat);
    clavicle.name = side === -1 ? 'bodyClavicleR' : 'bodyClavicleL';
    clavicle.castShadow = castShadow;

    const scapula = new THREE.Mesh(buildCyclistScapulaGeometry(side, 0), sculptedSkinMat);
    scapula.name = side === -1 ? 'bodyScapulaR' : 'bodyScapulaL';
    scapula.castShadow = castShadow;

    const shoulderCap = new THREE.Mesh(buildCyclistDeltoidCapGeometry(side, 0), sculptedSkinMat);
    shoulderCap.name = side === -1 ? 'bodyShoulderR' : 'bodyShoulderL';
    shoulderCap.castShadow = castShadow;

    const upper = new THREE.Mesh(upperArmGeo, sculptedSkinMat);
    upper.name = side === -1 ? 'upperArmRight' : 'upperArmLeft';
    upper.castShadow = castShadow;

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 10), skinMat);
    elbow.name = side === -1 ? 'bodyElbowR' : 'bodyElbowL';

    const forearm = new THREE.Mesh(forearmGeo, sculptedSkinMat);
    forearm.name = side === -1 ? 'forearmRight' : 'forearmLeft';
    forearm.castShadow = castShadow;

    const wrist = new THREE.Mesh(new THREE.SphereGeometry(0.0205, 12, 10), skinMat);
    wrist.name = side === -1 ? 'bodyWristR' : 'bodyWristL';
    wrist.scale.set(1.1, 0.78, 1.05);
    wrist.castShadow = castShadow;

    const hand = buildBareHoodHand(side, skinMat, castShadow);

    bodyGroup.add(clavicle, scapula, shoulderCap, upper, elbow, forearm, wrist, hand);
    arms.push({ side, clavicle, scapula, shoulderCap, upper, elbow, forearm, wrist, hand });
  }

  // Bare sculpted legs with integrated femoral-head dome (tStart = -0.11) & feet
  const legs: BodyLegRefs[] = [];
  for (const side of [-1, 1] as const) {
    const thigh = new THREE.Mesh(buildCyclistThighGeometry(side, 0, -0.11, 1, true), sculptedSkinMat);
    thigh.name = side === -1 ? 'thighRight' : 'thighLeft';
    thigh.castShadow = castShadow;

    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.047, 14, 12), skinMat);
    knee.name = side === -1 ? 'bodyKneeR' : 'bodyKneeL';
    knee.scale.set(0.9, 1.04, 1.12);

    const calf = new THREE.Mesh(buildCyclistCalfGeometry(side, 0, 0, 1, true), sculptedSkinMat);
    calf.name = side === -1 ? 'calfRight' : 'calfLeft';
    calf.castShadow = castShadow;

    const ankle = new THREE.Mesh(new THREE.SphereGeometry(0.025, 14, 12), skinMat);
    ankle.name = side === -1 ? 'bodyAnkleR' : 'bodyAnkleL';
    ankle.scale.set(0.88, 1.12, 1.08);
    ankle.castShadow = castShadow;

    const foot = buildBareFoot(side, sculptedSkinMat, castShadow);

    bodyGroup.add(thigh, knee, calf, ankle, foot);
    legs.push({ side, thigh, knee, calf, ankle, foot });
  }

  return {
    bodyGroup,
    bodyTorsoGroup,
    bodyTorso,
    spineRig,
    headAnchor: headGear.headAnchor,
    headBodyGroup: headGear.headBodyGroup,
    neckMesh: headGear.neckMesh,
    neckBaseJoint: headGear.neckBaseJoint,
    helmetGroup: headGear.helmetGroup,
    eyewearGroup: headGear.eyewearGroup,
    arms,
    legs,
  };
}
