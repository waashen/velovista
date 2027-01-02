import * as THREE from 'three';
import type { ApparelCatalogItem, RiderGender } from '../../types/ride';
import { buildSeparatedHeadGear } from './headAndHelmet';
import {
  DEFAULT_SHIN_LEN_REST,
  DEFAULT_THIGH_LEN_REST,
  buildCurvedTorsoGeometry,
  createCyclistHumanoidRig,
  type CyclistHumanoidRig,
} from './meshPrimitives';
import type { CyclistMaterials } from './types';

export interface BodyArmRefs {
  side: -1 | 1;
  hand: THREE.Group;
}

export interface BodyLegRefs {
  side: -1 | 1;
  foot: THREE.Group;
}

export interface CyclistBodyRefs {
  bodyGroup: THREE.Group;
  bodyTorsoGroup: THREE.Group;
  bodyTorso: THREE.SkinnedMesh;
  spineRig: CyclistHumanoidRig;
  headAnchor: THREE.Group;
  headBodyGroup: THREE.Group;
  helmetGroup: THREE.Group;
  eyewearGroup: THREE.Group;
  arms: BodyArmRefs[];
  legs: BodyLegRefs[];
}

/**
 * Builds the cyclist's standalone anatomical body (`cyclistBody`) as ONE unified,
 * watertight, GLB-ready 21-bone `SkinnedMesh` (`bodyTorso`) covering head, neck,
 * torso, shoulders, arms, hands, pelvis, thighs, knees, calves, ankles, and feet
 * (plus separate rear/crown hair & ear attachments inside `headAnchor`).
 */
export function buildCyclistBody(
  role: 'player' | 'ghost' | 'ambient',
  materials: CyclistMaterials,
  apparel?: ApparelCatalogItem,
  proportions?: { thighLengthM?: number; shinLengthM?: number; gender?: RiderGender },
): CyclistBodyRefs {
  const { castShadow, sculptedSkinMat } = materials;
  const thighLengthM = proportions?.thighLengthM ?? DEFAULT_THIGH_LEN_REST;
  const shinLengthM = proportions?.shinLengthM ?? DEFAULT_SHIN_LEN_REST;
  const gender: RiderGender = proportions?.gender ?? 'male';

  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'cyclistBody';

  // Torso pivots cleanly around the hip joint (Mid-HJC origin)
  const bodyTorsoGroup = new THREE.Group();
  bodyTorsoGroup.name = 'bodyTorsoPivot';
  bodyGroup.add(bodyTorsoGroup);

  // Unified 21-bone continuous anatomical humanoid SkinnedMesh (GLB-ready layout)
  const spineRig = createCyclistHumanoidRig('body', thighLengthM, shinLengthM);
  bodyTorsoGroup.add(spineRig.pelvisBone);

  const bodyTorso = new THREE.SkinnedMesh(
    buildCurvedTorsoGeometry({
      sliceStart: 0,
      sliceEnd: 0.935,
      radialInflate: 0,
      closeEnds: true,
      includePockets: false,
      scoopNeckline: false,
      roundTopDome: false,
      includeSleeves: true,
      sleeveEndT: 0.66,
      sleeveRings: 12,
      neckRings: 8,
      includeHead: true,
      includeFullArm: true,
      includePelvisAndLegs: true,
      includeFullLegs: true,
      includeHands: true,
      legEndT: 1.0,
      thighLengthM,
      shinLengthM,
      hipBoneIndices: [13, 14],
      gender,
    }),
    sculptedSkinMat,
  );
  bodyTorso.name = 'bodyTorso';
  bodyTorso.castShadow = castShadow;
  bodyTorso.frustumCulled = false;
  bodyTorsoGroup.add(bodyTorso);
  bodyTorso.bind(spineRig.skeleton);

  // Head attachments (ears, rear hair & optional ponytail) + separated helmet/eyewear references
  const headGear = buildSeparatedHeadGear(role, materials, apparel, gender);
  headGear.headAnchor.remove(headGear.helmetGroup);
  headGear.headAnchor.remove(headGear.eyewearGroup);
  bodyGroup.add(headGear.headAnchor);

  // Lightweight hand/foot transform trackers (skin geometry lives inside unified bodyTorso)
  const arms: BodyArmRefs[] = [];
  for (const side of [-1, 1] as const) {
    const hand = new THREE.Group();
    hand.name = side === -1 ? 'handRight' : 'handLeft';
    bodyGroup.add(hand);
    arms.push({ side, hand });
  }

  const legs: BodyLegRefs[] = [];
  for (const side of [-1, 1] as const) {
    const foot = new THREE.Group();
    foot.name = side === -1 ? 'footRight' : 'footLeft';
    bodyGroup.add(foot);
    legs.push({ side, foot });
  }

  return {
    bodyGroup,
    bodyTorsoGroup,
    bodyTorso,
    spineRig,
    headAnchor: headGear.headAnchor,
    headBodyGroup: headGear.headBodyGroup,
    helmetGroup: headGear.helmetGroup,
    eyewearGroup: headGear.eyewearGroup,
    arms,
    legs,
  };
}
