import * as THREE from 'three';
import { solveArmIK3D, solveLegIK3D } from '../../core/dynamics/ikMath';
import type { RiderPose } from '../../core/dynamics/riderPose';
import {
  DEFAULT_SHIN_LEN_REST,
  DEFAULT_THIGH_LEN_REST,
  E_SUP_REST,
  Q_HEAD_REST,
  Q_LEG_REST,
  getRestArmDir,
  getRestClavicleDir,
} from './meshPrimitives';

export type HumanoidBoneSlot =
  | 'pelvis'
  | 'lumbar'
  | 'thoracic'
  | 'clavicleR'
  | 'upperArmR'
  | 'clavicleL'
  | 'upperArmL'
  | 'neck'
  | 'head'
  | 'elbowR'
  | 'elbowL'
  | 'wristR'
  | 'wristL'
  | 'hipR'
  | 'hipL'
  | 'kneeR'
  | 'kneeL'
  | 'ankleR'
  | 'ankleL'
  | 'handR'
  | 'handL';

export const ALL_HUMANOID_SLOTS: readonly HumanoidBoneSlot[] = [
  'pelvis',
  'lumbar',
  'thoracic',
  'clavicleR',
  'upperArmR',
  'clavicleL',
  'upperArmL',
  'neck',
  'head',
  'elbowR',
  'elbowL',
  'wristR',
  'wristL',
  'hipR',
  'hipL',
  'kneeR',
  'kneeL',
  'ankleR',
  'ankleL',
  'handR',
  'handL',
] as const;

export type GlbRigConvention = 'velovista' | 'mixamo' | 'blender' | 'generic' | 'unrigged';

export interface GlbMappingReport {
  convention: GlbRigConvention;
  matchedSlots: HumanoidBoneSlot[];
  missingSlots: HumanoidBoneSlot[];
  totalBones: number;
  fingerBoneCount: number;
  skinnedMeshCount: number;
  morphTargetNames: string[];
  scaleFactor: number;
  isRideableHumanoid: boolean;
  flippedFacing?: boolean;
}

export interface BoneMapResult {
  bones: Partial<Record<HumanoidBoneSlot, THREE.Bone>>;
  convention: GlbRigConvention;
  totalBones: number;
  skinnedMeshCount: number;
}

/** Strips common exporter/rigging prefixes & normalizes separators to lowercase underscores. */
function normalizeBoneName(raw: string): string {
  let s = raw.trim();
  // Strip namespace prefix before ":" (e.g., "mixamorig:Hips" -> "Hips")
  const colonIdx = s.lastIndexOf(':');
  if (colonIdx >= 0) s = s.slice(colonIdx + 1);
  // Normalize separators
  s = s.replace(/[.\-\s]+/g, '_');
  // Strip common prefix tags repeatedly
  s = s.toLowerCase();
  s = s.replace(/^(mixamorig\d*_?|armature_|rig_|def_|org_|mch_|bip\d*_?|cc_base_)/, '');
  s = s.replace(/^_+/, '').replace(/_+$/, '');
  return s;
}

/** Returns exact canonical match aliases ordered from highest to lowest specificity. */
const SLOT_ALIASES: Readonly<Record<HumanoidBoneSlot, readonly string[]>> = {
  pelvis: ['bodyspinepelvis', 'hips', 'pelvis', 'hip', 'root_hips'],
  lumbar: ['bodyspinelumbar', 'spine', 'spine_01', 'spine1', 'spine01', 'waist', 'lumbar', 'abdomen'],
  thoracic: [
    'bodyspinethoracic',
    'spine2',
    'spine02',
    'spine_02',
    'spine_03',
    'chest',
    'upper_chest',
    'upperchest',
    'thoracic',
    'thorax',
  ],
  clavicleR: [
    'bodyclavicler',
    'rightshoulder',
    'shoulder_r',
    'r_shoulder',
    'clavicle_r',
    'r_clavicle',
    'rightclavicle',
    'clavicler',
    'collar_r',
  ],
  upperArmR: [
    'bodyupperarmr',
    'rightarm',
    'upper_arm_r',
    'upperarm_r',
    'r_upperarm',
    'r_upper_arm',
    'rightupperarm',
    'upperarmr',
    'arm_r',
  ],
  clavicleL: [
    'bodyclaviclel',
    'leftshoulder',
    'shoulder_l',
    'l_shoulder',
    'clavicle_l',
    'l_clavicle',
    'leftclavicle',
    'claviclel',
    'collar_l',
  ],
  upperArmL: [
    'bodyupperarml',
    'leftarm',
    'upper_arm_l',
    'upperarm_l',
    'l_upperarm',
    'l_upper_arm',
    'leftupperarm',
    'upperarml',
    'arm_l',
  ],
  neck: ['bodyneck', 'neck', 'neck_01', 'necktwist01', 'neck_twist_01', 'cervical'],
  head: ['bodyhead', 'head', 'headtop_end'],
  elbowR: [
    'bodyelbowr',
    'rightforearm',
    'forearm_r',
    'lower_arm_r',
    'lowerarm_r',
    'r_forearm',
    'r_lowerarm',
    'rightlowerarm',
    'elbow_r',
    'elbowr',
  ],
  elbowL: [
    'bodyelbowl',
    'leftforearm',
    'forearm_l',
    'lower_arm_l',
    'lowerarm_l',
    'l_forearm',
    'l_lowerarm',
    'leftlowerarm',
    'elbow_l',
    'elbowl',
  ],
  wristR: ['bodywristr', 'wrist_r', 'wristr', 'righthand', 'hand_r', 'r_hand', 'handr'],
  wristL: ['bodywristl', 'wrist_l', 'wristl', 'lefthand', 'hand_l', 'l_hand', 'handl'],
  handR: ['bodyhandr', 'righthandpalm', 'handpalm_r', 'righthand', 'hand_r', 'r_hand', 'handr'],
  handL: ['bodyhandl', 'lefthandpalm', 'handpalm_l', 'lefthand', 'hand_l', 'l_hand', 'handl'],
  hipR: [
    'bodyhipr',
    'rightupleg',
    'upleg_r',
    'thigh_r',
    'r_thigh',
    'r_upleg',
    'rightthigh',
    'hip_r',
    'hipr',
    'upperleg_r',
    'upper_leg_r',
  ],
  hipL: [
    'bodyhipl',
    'leftupleg',
    'upleg_l',
    'thigh_l',
    'l_thigh',
    'l_upleg',
    'leftthigh',
    'hip_l',
    'hipl',
    'upperleg_l',
    'upper_leg_l',
  ],
  kneeR: [
    'bodykneer',
    'rightleg',
    'shin_r',
    'calf_r',
    'lowerleg_r',
    'lower_leg_r',
    'r_shin',
    'r_calf',
    'r_lowerleg',
    'rightcalf',
    'rightshin',
    'knee_r',
    'kneer',
  ],
  kneeL: [
    'bodykneel',
    'leftleg',
    'shin_l',
    'calf_l',
    'lowerleg_l',
    'lower_leg_l',
    'l_shin',
    'l_calf',
    'l_lowerleg',
    'leftcalf',
    'leftshin',
    'knee_l',
    'kneel',
  ],
  ankleR: ['bodyankler', 'rightfoot', 'foot_r', 'r_foot', 'ankle_r', 'ankler', 'footr'],
  ankleL: ['bodyanklel', 'leftfoot', 'foot_l', 'l_foot', 'ankle_l', 'anklel', 'footl'],
};

const CORE_REQUIRED_SLOTS: readonly HumanoidBoneSlot[] = [
  'pelvis',
  'hipR',
  'hipL',
  'kneeR',
  'kneeL',
  'upperArmR',
  'upperArmL',
  'elbowR',
  'elbowL',
];

function detectConvention(
  rawBoneNames: string[],
  matched: Partial<Record<HumanoidBoneSlot, THREE.Bone>>,
  totalBones: number,
): GlbRigConvention {
  if (totalBones === 0 || Object.keys(matched).length === 0) return 'unrigged';
  const lower = rawBoneNames.map((n) => n.toLowerCase());
  const vvHits = lower.filter((n) => n.startsWith('bodyspine') || n.startsWith('bodyhip') || n.startsWith('bodyelbow')).length;
  if (vvHits >= 4 && matched.pelvis && matched.head && matched.ankleR && matched.ankleL) {
    return 'velovista';
  }
  if (lower.some((n) => n.includes('mixamorig'))) return 'mixamo';
  if (
    lower.some(
      (n) =>
        n.includes('upper_arm') ||
        n.includes('thigh.') ||
        n.includes('thigh_') ||
        n.includes('shin.') ||
        n.includes('shin_') ||
        n.includes('def-'),
    )
  ) {
    return 'blender';
  }
  if (matched.hipR && matched.kneeR && matched.upperArmR && matched.elbowR) {
    return 'generic';
  }
  return 'unrigged';
}

/**
 * Discovers bones across a loaded GLTF/GLB hierarchy and maps them onto
 * VeloVista's 21 canonical humanoid bone slots across VeloVista, Mixamo,
 * Blender/Rigify/MPFB2, VRM, Ready Player Me, Tripo, and Meshy rigs.
 */
export function mapHumanoidBones(root: THREE.Object3D): BoneMapResult {
  const allBones: THREE.Bone[] = [];
  const rawNames: string[] = [];
  const seenBones = new Set<THREE.Bone>();
  let skinnedMeshCount = 0;

  root.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh) {
      skinnedMeshCount += 1;
      for (const b of obj.skeleton.bones) {
        if (!seenBones.has(b)) {
          seenBones.add(b);
          allBones.push(b);
          rawNames.push(b.name);
        }
      }
    } else if (obj instanceof THREE.Bone && !seenBones.has(obj)) {
      seenBones.add(obj);
      allBones.push(obj);
      rawNames.push(obj.name);
    }
  });

  const normalizedMap = new Map<string, THREE.Bone>();
  for (const bone of allBones) {
    const key = normalizeBoneName(bone.name);
    if (key && !normalizedMap.has(key)) {
      normalizedMap.set(key, bone);
    }
    // Strip trailing Sketchfab node-index suffixes (e.g. "CC_Base_L_Thigh_06" -> "l_thigh", "CC_Base_R_Pinky3_0100" -> "r_pinky3")
    const stripped = key.replace(/_0?\d{2,3}$/, '');
    if (stripped && stripped !== key && !normalizedMap.has(stripped)) {
      normalizedMap.set(stripped, bone);
    }
  }

  const bones: Partial<Record<HumanoidBoneSlot, THREE.Bone>> = {};
  for (const slot of ALL_HUMANOID_SLOTS) {
    const aliases = SLOT_ALIASES[slot];
    for (const alias of aliases) {
      const hit = normalizedMap.get(alias);
      if (hit) {
        bones[slot] = hit;
        break;
      }
    }
  }

  // Fallback: single spine rig without separate thoracic bone
  if (!bones.thoracic && bones.lumbar) {
    // Check if there is a spine_02/spine1 not claimed
    for (const alt of ['spine2', 'spine02', 'spine_02', 'chest', 'upper_chest']) {
      const hit = normalizedMap.get(alt);
      if (hit && hit !== bones.lumbar) {
        bones.thoracic = hit;
        break;
      }
    }
  }

  // Character Creator rigs split Hip -> {Pelvis (legs), Waist (spine)}.
  // Promote pelvis to the shared hip root when pelvis is not an ancestor of the spine chain.
  if (bones.pelvis && (bones.lumbar || bones.thoracic)) {
    const spineTarget = bones.lumbar ?? bones.thoracic!;
    const isAncestor = (anc: THREE.Object3D, desc: THREE.Object3D): boolean => {
      let cur = desc.parent;
      while (cur) {
        if (cur === anc) return true;
        cur = cur.parent;
      }
      return false;
    };
    if (!isAncestor(bones.pelvis, spineTarget)) {
      const hipCandidate = normalizedMap.get('hip');
      if (
        hipCandidate &&
        isAncestor(hipCandidate, bones.pelvis) &&
        isAncestor(hipCandidate, spineTarget)
      ) {
        bones.pelvis = hipCandidate;
      }
    }
  }

  // If wrist and hand aliased to the same external bone (standard Mixamo/Blender),
  // keep wrist mapped and only populate hand independently when a distinct palm bone exists.
  if (bones.wristR && bones.handR === bones.wristR) {
    bones.handR = bones.wristR;
  }
  if (bones.wristL && bones.handL === bones.wristL) {
    bones.handL = bones.wristL;
  }

  const convention = detectConvention(rawNames, bones, allBones.length);
  return { bones, convention, totalBones: allBones.length, skinnedMeshCount };
}

type MorphKey =
  | 'breath'
  | 'aero'
  | 'upright'
  | 'sprint'
  | 'tuck'
  | 'offbike'
  | 'armFlexR'
  | 'armFlexL'
  | 'quadR'
  | 'hamR'
  | 'quadL'
  | 'hamL'
  | 'calfCR'
  | 'calfSR'
  | 'calfCL'
  | 'calfSL';

interface MorphBinding {
  mesh: THREE.SkinnedMesh;
  index: number;
  key: MorphKey;
}

const MORPH_KEY_ALIASES: ReadonlyArray<[MorphKey, readonly string[]]> = [
  ['breath', ['breath']],
  ['aero', ['aerohunch', 'aero_hunch', 'aero']],
  ['upright', ['uprightextend', 'upright_extend', 'upright']],
  ['sprint', ['sprint_corrective', 'sprint']],
  ['tuck', ['tuck_corrective', 'tuck', 'aero_tuck']],
  ['offbike', ['offbike_corrective', 'offbike', 'off_bike']],
  ['armFlexR', ['armflexr', 'arm_flex_r']],
  ['armFlexL', ['armflexl', 'arm_flex_l']],
  ['quadR', ['quadcontractr', 'quad_contract_r', 'quad_r', 'quadr']],
  ['hamR', ['hamstretchr', 'ham_stretch_r', 'ham_r', 'hamr']],
  ['quadL', ['quadcontractl', 'quad_contract_l', 'quad_l', 'quadl']],
  ['hamL', ['hamstretchl', 'ham_stretch_l', 'ham_l', 'haml']],
  ['calfCR', ['calfcontractr', 'calf_contract_r', 'calf_r', 'calfr']],
  ['calfSR', ['calfstretchr', 'calf_stretch_r']],
  ['calfCL', ['calfcontractl', 'calf_contract_l', 'calf_l', 'calfl']],
  ['calfSL', ['calfstretchL'.toLowerCase(), 'calf_stretch_l']],
];

interface CalibratedBone {
  bone: THREE.Bone;
  bindWorldQ: THREE.Quaternion;
  bindLocalQ: THREE.Quaternion;
  bindWorldPos: THREE.Vector3;
  restDirWorld: THREE.Vector3 | null;
}

interface CalibratedFinger {
  bone: THREE.Bone;
  bindLocalQ: THREE.Quaternion;
  localCurlAxis: THREE.Vector3;
  isThumb: boolean;
  level: 1 | 2 | 3;
}

interface ParsedFingerBone {
  side: 0 | 1; // 0 = Right, 1 = Left
  finger: 'index' | 'middle' | 'ring' | 'pinky' | 'thumb';
  level: 1 | 2 | 3;
}

function parseFingerBoneName(raw: string): ParsedFingerBone | null {
  const baseNorm = normalizeBoneName(raw);
  if (!baseNorm) return null;
  // Strip trailing Sketchfab numeric node-index suffix (e.g. "l_index1_067" -> "l_index1", "r_pinky3_0100" -> "r_pinky3")
  const norm = baseNorm.replace(/_0?\d{2,3}$/, '');

  // Mixamo / generic: righthandindex1, hand_r_middle_02, lefthandthumb3
  const mMix = norm.match(
    /^(?:(righthand|hand_r|r_hand)|(lefthand|hand_l|l_hand))_?(index|middle|mid|ring|pinky|little|thumb)_?(0?[123])$/,
  );
  if (mMix) {
    const side: 0 | 1 = mMix[1] ? 0 : 1;
    const fRaw = mMix[3];
    const finger = (
      fRaw === 'little' ? 'pinky' : fRaw === 'mid' ? 'middle' : fRaw
    ) as ParsedFingerBone['finger'];
    const level = Number(mMix[4]) as 1 | 2 | 3;
    return { side, finger, level };
  }

  // Character Creator / Sketchfab: l_index1, r_mid2, l_pinky3, r_thumb1
  const mCC = norm.match(/^(r|l)_(index|middle|mid|ring|pinky|little|thumb)_?(0?[123])$/);
  if (mCC) {
    const side: 0 | 1 = mCC[1] === 'r' ? 0 : 1;
    const fRaw = mCC[2];
    const finger = (
      fRaw === 'little' ? 'pinky' : fRaw === 'mid' ? 'middle' : fRaw
    ) as ParsedFingerBone['finger'];
    const level = Number(mCC[3]) as 1 | 2 | 3;
    return { side, finger, level };
  }

  // Blender / Rigify: f_index_01_r, thumb_02_l, finger_middle_03_r
  const mBl = norm.match(
    /^(?:f_|finger_)?(index|middle|mid|ring|pinky|little|thumb)_?(0?[123])_?(r|l)$/,
  );
  if (mBl) {
    const fRaw = mBl[1];
    const finger = (
      fRaw === 'little' ? 'pinky' : fRaw === 'mid' ? 'middle' : fRaw
    ) as ParsedFingerBone['finger'];
    const level = Number(mBl[2]) as 1 | 2 | 3;
    const side: 0 | 1 = mBl[3] === 'r' ? 0 : 1;
    return { side, finger, level };
  }

  return null;
}

export interface GlbHumanoidDriver {
  report: GlbMappingReport;
  headBone: THREE.Bone | null;
  update(pose: RiderPose): void;
  setStature(thighLengthM: number, shinLengthM: number): void;
}

export interface GlbHumanoidDriverOptions {
  thighLengthM?: number;
  shinLengthM?: number;
  autoScale?: boolean;
}

const CHILD_DIR_MAP: Partial<Record<HumanoidBoneSlot, HumanoidBoneSlot>> = {
  pelvis: 'thoracic',
  lumbar: 'thoracic',
  thoracic: 'neck',
  neck: 'head',
  clavicleR: 'upperArmR',
  upperArmR: 'elbowR',
  elbowR: 'wristR',
  clavicleL: 'upperArmL',
  upperArmL: 'elbowL',
  elbowL: 'wristL',
  hipR: 'kneeR',
  kneeR: 'ankleR',
  hipL: 'kneeL',
  kneeL: 'ankleL',
};

/**
 * Calibrates a loaded GLTF/GLB humanoid hierarchy from its rest/bind pose
 * (VeloVista canonical, Mixamo T-pose, Blender/Rigify A-pose, etc.) and returns
 * a zero-GC live `RiderPose` retargeter.
 */
export function createGlbHumanoidDriver(
  root: THREE.Group,
  options: GlbHumanoidDriverOptions = {},
): GlbHumanoidDriver {
  const {
    thighLengthM = DEFAULT_THIGH_LEN_REST,
    shinLengthM = DEFAULT_SHIN_LEN_REST,
    autoScale = true,
  } = options;

  const skinnedMeshes: THREE.SkinnedMesh[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh) {
      obj.frustumCulled = false;
      skinnedMeshes.push(obj);
    }
  });
  root.updateMatrixWorld(true);

  const mapRes = mapHumanoidBones(root);
  const { bones, convention, totalBones, skinnedMeshCount } = mapRes;

  const matchedSlots = ALL_HUMANOID_SLOTS.filter((s) => Boolean(bones[s]));
  const missingSlots = ALL_HUMANOID_SLOTS.filter((s) => !bones[s]);
  const hasSpine = Boolean(bones.lumbar || bones.thoracic);
  const isRideableHumanoid =
    hasSpine && CORE_REQUIRED_SLOTS.every((s) => Boolean(bones[s]));

  // Auto-scale external GLB models to match RiderStyle leg stature
  let scaleFactor = 1.0;
  let rawLegLen = 0;
  if (autoScale && isRideableHumanoid && convention !== 'velovista') {
    const targetLegLen = thighLengthM + shinLengthM;
    const measureLeg = (hip?: THREE.Bone, knee?: THREE.Bone, ankle?: THREE.Bone): number => {
      if (!hip || !knee) return 0;
      const pH = new THREE.Vector3();
      const pK = new THREE.Vector3();
      hip.getWorldPosition(pH);
      knee.getWorldPosition(pK);
      let len = pH.distanceTo(pK);
      if (ankle) {
        const pA = new THREE.Vector3();
        ankle.getWorldPosition(pA);
        len += pK.distanceTo(pA);
      }
      return len;
    };
    const legLen = Math.max(
      measureLeg(bones.hipR, bones.kneeR, bones.ankleR),
      measureLeg(bones.hipL, bones.kneeL, bones.ankleL),
    );
    rawLegLen = legLen;
    if (legLen > 0.005) {
      scaleFactor = targetLegLen / legLen;
    } else {
      const box = new THREE.Box3().setFromObject(root);
      const sizeY = box.max.y - box.min.y;
      if (sizeY > 0.005) scaleFactor = 1.68 / sizeY;
    }
    scaleFactor = Math.max(0.005, Math.min(200, scaleFactor));
    if (Math.abs(scaleFactor - 1) > 0.001) {
      root.scale.multiplyScalar(scaleFactor);
      root.updateMatrixWorld(true);
    }
  }

  // Auto-detect & fix -Z-facing external models (e.g. Soldier.glb where hipL.x < hipR.x)
  // strictly in root.parent (riderGroup) local space so turntable spin never false-triggers!
  const qCalParentInv = new THREE.Quaternion();
  if (root.parent) {
    root.parent.updateWorldMatrix(true, false);
    root.parent.getWorldQuaternion(qCalParentInv).invert();
  }
  let flippedFacing = false;
  if (convention !== 'velovista') {
    const leftRef = bones.hipL ?? bones.upperArmL;
    const rightRef = bones.hipR ?? bones.upperArmR;
    if (leftRef && rightRef) {
      const pL = new THREE.Vector3();
      const pR = new THREE.Vector3();
      leftRef.getWorldPosition(pL);
      rightRef.getWorldPosition(pR);
      if (root.parent) {
        root.parent.worldToLocal(pL);
        root.parent.worldToLocal(pR);
      }
      if (pL.x < pR.x) {
        // Flip model inside root around Y so +X is rider left and +Z is forward
        root.rotation.y += Math.PI;
        root.updateMatrixWorld(true);
        flippedFacing = true;
      }
    }
  }

  // Capture calibrated bind-pose transforms strictly in root's parent (riderGroup) frame
  const calibrated: Partial<Record<HumanoidBoneSlot, CalibratedBone>> = {};
  const tempPos = new THREE.Vector3();
  const tempChildPos = new THREE.Vector3();
  for (const slot of matchedSlots) {
    const bone = bones[slot]!;
    const bindWorldQ = new THREE.Quaternion();
    const bindWorldPos = new THREE.Vector3();
    bone.getWorldQuaternion(bindWorldQ);
    bindWorldQ.premultiply(qCalParentInv);
    bone.getWorldPosition(bindWorldPos);

    let restDirWorld: THREE.Vector3 | null = null;
    const childSlot = CHILD_DIR_MAP[slot];
    const childBone = childSlot ? bones[childSlot] : undefined;
    if (childBone) {
      bone.getWorldPosition(tempPos);
      childBone.getWorldPosition(tempChildPos);
      const d = tempChildPos.clone().sub(tempPos).applyQuaternion(qCalParentInv);
      if (d.lengthSq() > 1e-6) {
        restDirWorld = d.normalize();
      }
    }

    calibrated[slot] = {
      bone,
      bindWorldQ,
      bindLocalQ: bone.quaternion.clone(),
      bindWorldPos,
      restDirWorld,
    };
  }

  // Calibrate overall upright/rest spine direction (pelvis/Mid-HJC -> neck or thoracic) & torso length
  const restSpineDir = new THREE.Vector3(0, 1, 0);
  let torsoLen = 0.45;
  if (bones.pelvis && (bones.neck || bones.thoracic)) {
    const pPelv = new THREE.Vector3();
    const pTop = new THREE.Vector3();
    if (bones.hipR && bones.hipL) {
      bones.hipR.getWorldPosition(tempPos);
      bones.hipL.getWorldPosition(tempChildPos);
      pPelv.lerpVectors(tempPos, tempChildPos, 0.5);
    } else {
      bones.pelvis.getWorldPosition(pPelv);
    }
    (bones.neck ?? bones.thoracic)!.getWorldPosition(pTop);
    const sp = pTop.sub(pPelv).applyQuaternion(qCalParentInv);
    if (sp.lengthSq() > 1e-6) {
      torsoLen = sp.length();
      restSpineDir.copy(sp).normalize();
    }
  }

  // Discover optional forearm twist bones (DEF-forearm_twist_{R,L}) for smooth pronation/supination
  const forearmTwistBones: [THREE.Bone | null, THREE.Bone | null] = [null, null];
  const forearmTwistBindLocalQ: [THREE.Quaternion, THREE.Quaternion] = [
    new THREE.Quaternion(),
    new THREE.Quaternion(),
  ];
  if (convention !== 'velovista') {
    const checkTwist = (bone: THREE.Bone) => {
      const k = normalizeBoneName(bone.name);
      if (k === 'forearm_twist_r' || k === 'lowerarm_twist_r') {
        forearmTwistBones[0] = bone;
        forearmTwistBindLocalQ[0].copy(bone.quaternion);
      } else if (k === 'forearm_twist_l' || k === 'lowerarm_twist_l') {
        forearmTwistBones[1] = bone;
        forearmTwistBindLocalQ[1].copy(bone.quaternion);
      }
    };
    root.traverse((obj) => {
      if (obj instanceof THREE.SkinnedMesh) {
        for (const b of obj.skeleton.bones) checkTwist(b);
      } else if (obj instanceof THREE.Bone) {
        checkTwist(obj);
      }
    });
  }

  // Discover & calibrate finger phalanx bones (Mixamo, Blender/Rigify) for automatic handlebar grip curling
  const calibratedFingers: CalibratedFinger[] = [];
  const middle1Bone: [THREE.Bone | null, THREE.Bone | null] = [null, null];
  const seenFingerBones = new Set<THREE.Bone>();
  const qFingerBindWorld = new THREE.Quaternion();
  const qFingerBindWorldInv = new THREE.Quaternion();
  const vPalmDown = new THREE.Vector3(0, -1, 0);
  const vThumbPalm = new THREE.Vector3(0, -1, -0.35).normalize();
  const vFingerDir = new THREE.Vector3();
  const vWorldFlexAxis = new THREE.Vector3();

  if (convention !== 'velovista') {
    const collectBone = (bone: THREE.Bone) => {
      if (seenFingerBones.has(bone)) return;
      seenFingerBones.add(bone);
      const parsed = parseFingerBoneName(bone.name);
      if (!parsed) return;
      if (parsed.finger === 'middle' && parsed.level === 1 && !middle1Bone[parsed.side]) {
        middle1Bone[parsed.side] = bone;
      }

      bone.getWorldQuaternion(qFingerBindWorld);
      qFingerBindWorld.premultiply(qCalParentInv);
      qFingerBindWorldInv.copy(qFingerBindWorld).invert();

      bone.getWorldPosition(tempPos);
      const childBone = bone.children.find((c): c is THREE.Bone => c instanceof THREE.Bone);
      vFingerDir.set(0, 0, 0);
      if (childBone) {
        childBone.getWorldPosition(tempChildPos);
        vFingerDir.subVectors(tempChildPos, tempPos).applyQuaternion(qCalParentInv);
      } else if (bone.parent instanceof THREE.Bone) {
        bone.parent.getWorldPosition(tempChildPos);
        vFingerDir.subVectors(tempPos, tempChildPos).applyQuaternion(qCalParentInv);
      }
      if (vFingerDir.lengthSq() < 1e-8) {
        const elbowSlot: HumanoidBoneSlot = parsed.side === 0 ? 'elbowR' : 'elbowL';
        if (calibrated[elbowSlot]?.restDirWorld) {
          vFingerDir.copy(calibrated[elbowSlot]!.restDirWorld!);
        } else {
          vFingerDir.set(parsed.side === 0 ? -1 : 1, 0, 0);
        }
      }
      vFingerDir.normalize();

      const isThumb = parsed.finger === 'thumb';
      const palmRef = isThumb ? vThumbPalm : vPalmDown;
      vWorldFlexAxis.crossVectors(vFingerDir, palmRef);
      if (vWorldFlexAxis.lengthSq() < 1e-6) {
        vWorldFlexAxis.set(0, 0, parsed.side === 0 ? 1 : -1);
      }
      vWorldFlexAxis.normalize();

      const localCurlAxis = vWorldFlexAxis.clone().applyQuaternion(qFingerBindWorldInv).normalize();
      calibratedFingers.push({
        bone,
        bindLocalQ: bone.quaternion.clone(),
        localCurlAxis,
        isThumb,
        level: parsed.level,
      });
    };

    root.traverse((obj) => {
      if (obj instanceof THREE.SkinnedMesh) {
        for (const b of obj.skeleton.bones) collectBone(b);
      } else if (obj instanceof THREE.Bone) {
        collectBone(obj);
      }
    });
  }

  // Calibrate forearm/palm-aligned hand forward axis and palm center length in riderGroup bind space
  const restHandFwd: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(1, 0, 0),
  ];
  const extPalmLen: [number, number] = [0.045, 0.045];
  const restHandBasisInv: [THREE.Quaternion, THREE.Quaternion] = [
    new THREE.Quaternion(),
    new THREE.Quaternion(),
  ];
  const tmpBasisX = new THREE.Vector3();
  const tmpBasisY = new THREE.Vector3();
  const tmpBasisZ = new THREE.Vector3();
  const tmpBasisMat = new THREE.Matrix4();
  const worldUp = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < 2; i++) {
    const wristSlot: HumanoidBoneSlot = i === 0 ? 'wristR' : 'wristL';
    const elbowSlot: HumanoidBoneSlot = i === 0 ? 'elbowR' : 'elbowL';
    const wBone = bones[wristSlot];
    const m1 = middle1Bone[i];
    if (wBone && m1) {
      wBone.getWorldPosition(tempPos);
      m1.getWorldPosition(tempChildPos);
      const dist = tempPos.distanceTo(tempChildPos);
      if (dist > 0.01) {
        extPalmLen[i] = Math.max(0.032, Math.min(0.078, dist * 0.52));
      }
      const d = tempChildPos.sub(tempPos).applyQuaternion(qCalParentInv);
      if (d.lengthSq() > 1e-8) {
        restHandFwd[i].copy(d).normalize();
      } else if (calibrated[elbowSlot]?.restDirWorld) {
        restHandFwd[i].copy(calibrated[elbowSlot]!.restDirWorld!);
      }
    } else if (calibrated[elbowSlot]?.restDirWorld) {
      restHandFwd[i].copy(calibrated[elbowSlot]!.restDirWorld!);
    }

    // Build orthonormal hand rest basis (Z = fingers fwd, Y = back-of-hand up, X = side)
    tmpBasisZ.copy(restHandFwd[i]).normalize();
    tmpBasisY.copy(worldUp).addScaledVector(tmpBasisZ, -worldUp.dot(tmpBasisZ));
    if (tmpBasisY.lengthSq() < 1e-6) {
      tmpBasisY.set(0, 0, -1).addScaledVector(tmpBasisZ, tmpBasisZ.z);
    }
    tmpBasisY.normalize();
    tmpBasisX.crossVectors(tmpBasisY, tmpBasisZ).normalize();
    tmpBasisMat.makeBasis(tmpBasisX, tmpBasisY, tmpBasisZ);
    restHandBasisInv[i].setFromRotationMatrix(tmpBasisMat).invert();
  }

  // Measure the external character's actual scaled limb segment lengths for exact 2-bone IK contact
  const measureSegLen = (a?: THREE.Bone, b?: THREE.Bone, fallback: number = 0.25): number => {
    if (!a || !b) return fallback;
    a.getWorldPosition(tempPos);
    b.getWorldPosition(tempChildPos);
    const d = tempPos.distanceTo(tempChildPos);
    return d > 0.02 ? d : fallback;
  };
  const extUpperArmLen: [number, number] = [
    measureSegLen(bones.upperArmR, bones.elbowR, 0.291),
    measureSegLen(bones.upperArmL, bones.elbowL, 0.291),
  ];
  const extForearmLen: [number, number] = [
    measureSegLen(bones.elbowR, bones.wristR ?? bones.handR, 0.257),
    measureSegLen(bones.elbowL, bones.wristL ?? bones.handL, 0.257),
  ];
  const extThighLen: [number, number] = [
    measureSegLen(bones.hipR, bones.kneeR, thighLengthM),
    measureSegLen(bones.hipL, bones.kneeL, thighLengthM),
  ];
  const extShinLen: [number, number] = [
    measureSegLen(bones.kneeR, bones.ankleR, shinLengthM),
    measureSegLen(bones.kneeL, bones.ankleL, shinLengthM),
  ];

  // Collect morph target dictionaries across all skinned meshes
  const morphTargetNames: string[] = [];
  const morphBindings: MorphBinding[] = [];
  const seenMorphNames = new Set<string>();
  for (const mesh of skinnedMeshes) {
    const dict = mesh.morphTargetDictionary;
    if (!dict) continue;
    for (const [name, index] of Object.entries(dict)) {
      if (!seenMorphNames.has(name)) {
        seenMorphNames.add(name);
        morphTargetNames.push(name);
      }
      const norm = normalizeBoneName(name);
      for (const [key, aliases] of MORPH_KEY_ALIASES) {
        if (aliases.includes(norm)) {
          morphBindings.push({ mesh, index, key });
          break;
        }
      }
    }
  }

  const report: GlbMappingReport = {
    convention,
    matchedSlots,
    missingSlots,
    totalBones,
    fingerBoneCount: calibratedFingers.length,
    skinnedMeshCount,
    morphTargetNames,
    scaleFactor,
    isRideableHumanoid,
    flippedFacing,
  };

  // Zero-GC scratch math for live RiderPose updates
  const restClavR = getRestClavicleDir(-1);
  const restClavL = getRestClavicleDir(1);
  const restArmR = getRestArmDir(-1);
  const restArmL = getRestArmDir(1);
  const qHeadRestInv = Q_HEAD_REST.clone().invert();
  const qLegRestInv = Q_LEG_REST.clone().invert();
  const eScratch = new THREE.Euler(0, 0, 0, 'XYZ');
  const mBasis = new THREE.Matrix4();
  const qTorso = new THREE.Quaternion();
  const qInvTorso = new THREE.Quaternion();
  const qLumbar = new THREE.Quaternion();
  const qThor = new THREE.Quaternion();
  const qThorWorld = new THREE.Quaternion();
  const qInvThor = new THREE.Quaternion();
  const qNeckLocal = new THREE.Quaternion();
  const qNeckWorld = new THREE.Quaternion();
  const qInvNeck = new THREE.Quaternion();
  const qHeadWorld = new THREE.Quaternion();
  const qClavWorld = new THREE.Quaternion();
  const qInvClav = new THREE.Quaternion();
  const qUpperArmWorld = new THREE.Quaternion();
  const qInvUpperArm = new THREE.Quaternion();
  const qElbowWorld = new THREE.Quaternion();
  const qInvElbow = new THREE.Quaternion();
  const qHandWorld = new THREE.Quaternion();
  const qHipLocal = new THREE.Quaternion();
  const qHipWorld = new THREE.Quaternion();
  const qInvHip = new THREE.Quaternion();
  const qShinWorld = new THREE.Quaternion();
  const qKneeLocal = new THREE.Quaternion();
  const qKneeWorld = new THREE.Quaternion();
  const qInvKnee = new THREE.Quaternion();
  const qFootWorld = new THREE.Quaternion();
  const qParentWorld = new THREE.Quaternion();
  const qInvParentWorld = new THREE.Quaternion();
  const qTargetWorld = new THREE.Quaternion();
  const qSwing = new THREE.Quaternion();
  const qSelfWorld = new THREE.Quaternion();
  const qRiderWorld = new THREE.Quaternion();
  const qRiderInv = new THREE.Quaternion();
  const qParentRider = new THREE.Quaternion();
  const qSpineSwing = new THREE.Quaternion();
  const qYawRoll = new THREE.Quaternion();
  const qTorsoDelta = new THREE.Quaternion();
  const qLumbarDelta = new THREE.Quaternion();
  const qThorDelta = new THREE.Quaternion();
  const mRiderInv = new THREE.Matrix4();
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vDir = new THREE.Vector3();
  const vTmp = new THREE.Vector3();
  const vPelvWorld = new THREE.Vector3();
  const vPelvRider = new THREE.Vector3();
  const vFwd = new THREE.Vector3(0, 0, 1);
  const vSagFwd = new THREE.Vector3();
  const vLegX = new THREE.Vector3();
  const vLegY = new THREE.Vector3();
  const vLegZ = new THREE.Vector3();
  const vRefX = new THREE.Vector3();
  const vRefY = new THREE.Vector3();
  const vRefZ = new THREE.Vector3();
  const mRefBasis = new THREE.Matrix4();
  const qRefBasisInv = new THREE.Quaternion();
  const qLiveBasis = new THREE.Quaternion();
  const vXAxis = new THREE.Vector3(1, 0, 0);
  const vUp = new THREE.Vector3(0, 1, 0);
  const vGripFwd = new THREE.Vector3();
  const vGripUp = new THREE.Vector3();
  const vGripX = new THREE.Vector3();
  const qExtraLean = new THREE.Quaternion();
  const qPelvisCurve = new THREE.Quaternion();
  const qFingerCurl = new THREE.Quaternion();
  const qCarriedWorld = new THREE.Quaternion();
  const qCarryDelta = new THREE.Quaternion();
  const vCarriedDir = new THREE.Vector3();
  const vOrthoAxis = new THREE.Vector3();
  const vTargetWrists: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  const vPoseWrist = new THREE.Vector3();

  const applyMorphs = (pose: RiderPose) => {
    // Default VeloVista 13-index direct binding when exported without named morphTargetDictionary
    if (convention === 'velovista' && morphBindings.length === 0) {
      for (const mesh of skinnedMeshes) {
        const inf = mesh.morphTargetInfluences;
        if (!inf || inf.length < 13) continue;
        inf[0] = pose.breathMorph;
        inf[1] = pose.aeroTorsoMorph;
        inf[2] = pose.uprightTorsoMorph;
        inf[3] = pose.arms[0].upperMorph;
        inf[4] = pose.arms[1].upperMorph;
        inf[5] = pose.legs[0].quadMorph;
        inf[6] = pose.legs[0].hamStretchMorph;
        inf[7] = pose.legs[1].quadMorph;
        inf[8] = pose.legs[1].hamStretchMorph;
        inf[9] = pose.legs[0].calfContractMorph;
        inf[10] = pose.legs[0].calfStretchMorph;
        inf[11] = pose.legs[1].calfContractMorph;
        inf[12] = pose.legs[1].calfStretchMorph;
      }
      return;
    }

    for (const mb of morphBindings) {
      const inf = mb.mesh.morphTargetInfluences;
      if (!inf) continue;
      let val = 0;
      switch (mb.key) {
        case 'breath': val = pose.breathMorph; break;
        case 'aero': val = pose.aeroTorsoMorph; break;
        case 'upright': val = pose.uprightTorsoMorph; break;
        case 'sprint': val = pose.sprintFactor; break;
        case 'tuck': val = pose.descentTuckFactor; break;
        case 'offbike': val = pose.offbikeFactor; break;
        case 'armFlexR': val = pose.arms[0].upperMorph; break;
        case 'armFlexL': val = pose.arms[1].upperMorph; break;
        case 'quadR': val = pose.legs[0].quadMorph; break;
        case 'hamR': val = pose.legs[0].hamStretchMorph; break;
        case 'quadL': val = pose.legs[1].quadMorph; break;
        case 'hamL': val = pose.legs[1].hamStretchMorph; break;
        case 'calfCR': val = pose.legs[0].calfContractMorph; break;
        case 'calfSR': val = pose.legs[0].calfStretchMorph; break;
        case 'calfCL': val = pose.legs[1].calfContractMorph; break;
        case 'calfSL': val = pose.legs[1].calfStretchMorph; break;
      }
      inf[mb.index] = val;
    }
  };

  /** Converts a `riderGroup`-local target orientation into `bone.parent` local space. */
  const setBoneRiderRotation = (slot: HumanoidBoneSlot, targetRiderQ: THREE.Quaternion) => {
    const cal = calibrated[slot];
    if (!cal) return;
    const parent = cal.bone.parent;
    if (parent) {
      parent.updateWorldMatrix(true, false);
      parent.getWorldQuaternion(qParentWorld);
      qParentRider.copy(qRiderInv).multiply(qParentWorld);
      qInvParentWorld.copy(qParentRider).invert();
      cal.bone.quaternion.copy(qInvParentWorld).multiply(targetRiderQ);
    } else {
      cal.bone.quaternion.copy(targetRiderQ);
    }
    cal.bone.updateWorldMatrix(false, true);
  };

  const swingBoneToRiderDir = (
    slot: HumanoidBoneSlot,
    tx: number,
    ty: number,
    tz: number,
  ) => {
    const cal = calibrated[slot];
    if (!cal || !cal.restDirWorld) return;
    vDir.set(tx, ty, tz);
    if (vDir.lengthSq() < 1e-8) return;
    vDir.normalize();
    qSwing.setFromUnitVectors(cal.restDirWorld, vDir);
    qTargetWorld.copy(qSwing).multiply(cal.bindWorldQ);
    setBoneRiderRotation(slot, qTargetWorld);
  };

  /**
   * Minimal-twist shortest-arc swing relative to the bone's parent-carried bind orientation.
   * Prevents the 57°-94° axial counter-twist ("candy-wrapper" shoulder pinch) that occurs when
   * swinging from absolute restDirWorld onto a pitched cycling torso.
   */
  const swingBoneFromParentCarried = (
    slot: HumanoidBoneSlot,
    tx: number,
    ty: number,
    tz: number,
  ) => {
    const cal = calibrated[slot];
    if (!cal || !cal.restDirWorld) return;
    vDir.set(tx, ty, tz);
    if (vDir.lengthSq() < 1e-8) return;
    vDir.normalize();

    if (cal.bone.parent) {
      cal.bone.parent.updateWorldMatrix(true, false);
      cal.bone.parent.getWorldQuaternion(qParentWorld);
      qParentRider.copy(qRiderInv).multiply(qParentWorld);
      qCarriedWorld.copy(qParentRider).multiply(cal.bindLocalQ);
    } else {
      qCarriedWorld.copy(cal.bindWorldQ);
    }

    qCarryDelta.copy(qCarriedWorld).multiply(qInvParentWorld.copy(cal.bindWorldQ).invert());
    vCarriedDir.copy(cal.restDirWorld).applyQuaternion(qCarryDelta).normalize();

    if (vCarriedDir.dot(vDir) < -0.999) {
      vOrthoAxis.crossVectors(vCarriedDir, Math.abs(vCarriedDir.y) < 0.9 ? vUp : vXAxis).normalize();
      qSwing.setFromAxisAngle(vOrthoAxis, Math.PI);
    } else {
      qSwing.setFromUnitVectors(vCarriedDir, vDir);
    }
    qTargetWorld.copy(qSwing).multiply(qCarriedWorld);
    setBoneRiderRotation(slot, qTargetWorld);
  };

  /** Zero-twist sagittal-plane leg segment retargeting (keeps patella/knee pointing forward +Z). */
  const orientLegBoneZeroTwist = (
    slot: HumanoidBoneSlot,
    tx: number,
    ty: number,
    tz: number,
    fwdHint: THREE.Vector3,
  ) => {
    const cal = calibrated[slot];
    if (!cal || !cal.restDirWorld) return;
    vDir.set(tx, ty, tz);
    if (vDir.lengthSq() < 1e-8) return;
    vDir.normalize();

    // Rest orthonormal basis anchored to restDirWorld & anterior +Z
    vRefY.copy(cal.restDirWorld).negate();
    vRefZ.copy(vFwd).addScaledVector(vRefY, -vFwd.dot(vRefY));
    if (vRefZ.lengthSq() < 1e-6) vRefZ.set(0, 0, 1);
    vRefZ.normalize();
    vRefX.crossVectors(vRefY, vRefZ).normalize();
    mRefBasis.makeBasis(vRefX, vRefY, vRefZ);
    qRefBasisInv.setFromRotationMatrix(mRefBasis).invert();

    // Live orthonormal basis anchored to live segment direction & anterior hint
    vLegY.copy(vDir).negate();
    vLegZ.copy(fwdHint).addScaledVector(vLegY, -fwdHint.dot(vLegY));
    if (vLegZ.lengthSq() < 1e-6) vLegZ.set(0, 0, 1);
    vLegZ.normalize();
    vLegX.crossVectors(vLegY, vLegZ).normalize();
    mBasis.makeBasis(vLegX, vLegY, vLegZ);
    qLiveBasis.setFromRotationMatrix(mBasis);

    qSwing.copy(qLiveBasis).multiply(qRefBasisInv);
    qTargetWorld.copy(qSwing).multiply(cal.bindWorldQ);
    setBoneRiderRotation(slot, qTargetWorld);
  };

  const updateVelovista = (pose: RiderPose) => {
    root.position.set(pose.torsoPos.x, pose.torsoPos.y, pose.torsoPos.z);
    root.rotation.set(pose.torsoRot.x, pose.torsoRot.y, pose.torsoRot.z);

    if (bones.lumbar) bones.lumbar.rotation.set(pose.lumbarRot.x, pose.lumbarRot.y, pose.lumbarRot.z);
    if (bones.thoracic) bones.thoracic.rotation.set(pose.thoracicRot.x, pose.thoracicRot.y, pose.thoracicRot.z);

    qTorso.setFromEuler(eScratch.set(pose.torsoRot.x, pose.torsoRot.y, pose.torsoRot.z, 'XYZ'));
    qInvTorso.copy(qTorso).invert();
    qLumbar.setFromEuler(eScratch.set(pose.lumbarRot.x, pose.lumbarRot.y, pose.lumbarRot.z, 'XYZ'));
    qThor.setFromEuler(eScratch.set(pose.thoracicRot.x, pose.thoracicRot.y, pose.thoracicRot.z, 'XYZ'));
    qThorWorld.copy(qTorso).multiply(qLumbar).multiply(qThor);
    qInvThor.copy(qThorWorld).invert();

    // Neck & head
    if (bones.neck) {
      vA.set(pose.neckBasePos.x, pose.neckBasePos.y, pose.neckBasePos.z);
      vB.set(pose.neckTopPos.x, pose.neckTopPos.y, pose.neckTopPos.z);
      vDir.subVectors(vB, vA).applyQuaternion(qInvThor).normalize();
      qNeckLocal.setFromUnitVectors(E_SUP_REST, vDir);
      bones.neck.quaternion.copy(qNeckLocal);

      if (bones.head) {
        qNeckWorld.copy(qThorWorld).multiply(qNeckLocal);
        qInvNeck.copy(qNeckWorld).invert();
        qHeadWorld.setFromEuler(
          eScratch.set(pose.headGearWorldRot.x, pose.headGearWorldRot.y, pose.headGearWorldRot.z, 'XYZ'),
        );
        vTmp.set(pose.headGearWorldPos.x, pose.headGearWorldPos.y, pose.headGearWorldPos.z);
        vTmp.sub(vA).applyQuaternion(qInvNeck);
        bones.head.position.copy(vTmp);
        bones.head.quaternion.copy(qInvNeck).multiply(qHeadWorld).multiply(qHeadRestInv);
      }
    }

    // Arms
    for (let i = 0; i < 2; i++) {
      const ap = pose.arms[i];
      const clav = i === 0 ? bones.clavicleR : bones.clavicleL;
      const upper = i === 0 ? bones.upperArmR : bones.upperArmL;
      const elbow = i === 0 ? bones.elbowR : bones.elbowL;
      const wrist = i === 0 ? bones.wristR : bones.wristL;
      const hand = i === 0 ? bones.handR : bones.handL;
      const restClav = i === 0 ? restClavR : restClavL;
      const restArm = i === 0 ? restArmR : restArmL;
      if (!clav || !upper) continue;

      vA.set(ap.clavicleStartPos.x, ap.clavicleStartPos.y, ap.clavicleStartPos.z);
      vB.set(ap.acromionPos.x, ap.acromionPos.y, ap.acromionPos.z);
      vDir.subVectors(vB, vA).applyQuaternion(qInvThor).normalize();
      clav.quaternion.setFromUnitVectors(restClav, vDir);
      qClavWorld.copy(qThorWorld).multiply(clav.quaternion);
      qInvClav.copy(qClavWorld).invert();

      vB.set(ap.shoulderPos.x, ap.shoulderPos.y, ap.shoulderPos.z);
      vTmp.subVectors(vB, vA).applyQuaternion(qInvClav);
      upper.position.copy(vTmp);

      vA.set(ap.elbowPos.x, ap.elbowPos.y, ap.elbowPos.z);
      vDir.subVectors(vA, vB).applyQuaternion(qInvClav).normalize();
      upper.quaternion.setFromUnitVectors(restArm, vDir);

      if (elbow) {
        qUpperArmWorld.copy(qClavWorld).multiply(upper.quaternion);
        qInvUpperArm.copy(qUpperArmWorld).invert();
        vTmp.subVectors(vA, vB).applyQuaternion(qInvUpperArm);
        elbow.position.copy(vTmp);

        vB.set(ap.wristPos.x, ap.wristPos.y, ap.wristPos.z);
        vDir.subVectors(vB, vA).applyQuaternion(qInvUpperArm).normalize();
        elbow.quaternion.setFromUnitVectors(restArm, vDir);

        qElbowWorld.copy(qUpperArmWorld).multiply(elbow.quaternion);
        qInvElbow.copy(qElbowWorld).invert();
        if (wrist) {
          vTmp.subVectors(vB, vA).applyQuaternion(qInvElbow);
          wrist.position.copy(vTmp);
          wrist.quaternion.identity();
        }
        if (hand && hand !== wrist) {
          qHandWorld.setFromEuler(eScratch.set(ap.handRot.x, ap.handRot.y, ap.handRot.z, 'XYZ'));
          vA.set(ap.handPos.x, ap.handPos.y, ap.handPos.z);
          vTmp.subVectors(vA, vB).applyQuaternion(qInvElbow);
          hand.position.copy(vTmp);
          hand.quaternion.copy(qInvElbow).multiply(qHandWorld);
        }
      }
    }

    // Legs
    vSagFwd.copy(vFwd).applyQuaternion(qInvTorso);
    for (let i = 0; i < 2; i++) {
      const lp = pose.legs[i];
      const hip = i === 0 ? bones.hipR : bones.hipL;
      const knee = i === 0 ? bones.kneeR : bones.kneeL;
      const ankle = i === 0 ? bones.ankleR : bones.ankleL;
      if (!hip) continue;

      vA.set(lp.hipPos.x, lp.hipPos.y, lp.hipPos.z);
      vB.set(lp.kneePos.x, lp.kneePos.y, lp.kneePos.z);
      vDir.subVectors(vB, vA).applyQuaternion(qInvTorso).normalize();
      vLegY.copy(vDir).negate();
      vLegZ.copy(vSagFwd).addScaledVector(vLegY, -vSagFwd.dot(vLegY));
      if (vLegZ.lengthSq() < 1e-6) vLegZ.set(0, 0, 1);
      vLegZ.normalize();
      vLegX.crossVectors(vLegY, vLegZ).normalize();
      mBasis.makeBasis(vLegX, vLegY, vLegZ);
      qHipLocal.setFromRotationMatrix(mBasis).multiply(qLegRestInv);
      hip.quaternion.copy(qHipLocal);

      if (knee) {
        qHipWorld.copy(qTorso).multiply(qHipLocal);
        qInvHip.copy(qHipWorld).invert();
        vTmp.subVectors(vB, vA).applyQuaternion(qInvHip);
        knee.position.copy(vTmp);

        vA.set(lp.anklePos.x, lp.anklePos.y, lp.anklePos.z);
        vDir.subVectors(vA, vB).normalize();
        vLegY.copy(vDir).negate();
        vLegZ.copy(vFwd).addScaledVector(vLegY, -vFwd.dot(vLegY));
        if (vLegZ.lengthSq() < 1e-6) vLegZ.set(0, 0, 1);
        vLegZ.normalize();
        vLegX.crossVectors(vLegY, vLegZ).normalize();
        mBasis.makeBasis(vLegX, vLegY, vLegZ);
        qShinWorld.setFromRotationMatrix(mBasis).multiply(qLegRestInv);
        qKneeLocal.copy(qInvHip).multiply(qShinWorld);
        knee.quaternion.copy(qKneeLocal);

        if (ankle) {
          qKneeWorld.copy(qHipWorld).multiply(qKneeLocal);
          qInvKnee.copy(qKneeWorld).invert();
          vTmp.subVectors(vA, vB).applyQuaternion(qInvKnee);
          ankle.position.copy(vTmp);
          qFootWorld.setFromEuler(eScratch.set(lp.footRot.x, lp.footRot.y, lp.footRot.z, 'XYZ'));
          ankle.quaternion.copy(qInvKnee).multiply(qFootWorld);
        }
      }
    }

    root.updateMatrixWorld(true);
    applyMorphs(pose);
  };

  const updateExternalHumanoid = (pose: RiderPose) => {
    const pelvisCal = calibrated.pelvis;
    if (!pelvisCal) return;

    // 0. Compute riderGroup (root.parent) inverse transform so spinning Garage
    //    turntable or world road translation NEVER contaminates local pose math!
    if (root.parent) {
      root.parent.updateWorldMatrix(true, false);
      mRiderInv.copy(root.parent.matrixWorld).invert();
      root.parent.getWorldQuaternion(qRiderWorld);
      qRiderInv.copy(qRiderWorld).invert();
    } else {
      mRiderInv.identity();
      qRiderInv.identity();
    }

    // 1. Swing upright T-pose/A-pose spine onto actual live cycling torso angle (pelvis -> neckBase)
    vDir.set(
      pose.neckBasePos.x - pose.torsoPos.x,
      pose.neckBasePos.y - pose.torsoPos.y,
      pose.neckBasePos.z - pose.torsoPos.z,
    );
    if (vDir.lengthSq() > 1e-6) {
      vDir.normalize();
      qSpineSwing.setFromUnitVectors(restSpineDir, vDir);
    } else {
      qSpineSwing.identity();
    }
    qYawRoll.setFromEuler(eScratch.set(0, pose.torsoRot.y, pose.torsoRot.z, 'XYZ'));
    qTorsoDelta.copy(qYawRoll).multiply(qSpineSwing);

    const anchorMidHipToTorso = () => {
      root.updateWorldMatrix(true, true);
      if (bones.hipR && bones.hipL) {
        bones.hipR.getWorldPosition(vA);
        bones.hipL.getWorldPosition(vB);
        vPelvWorld.lerpVectors(vA, vB, 0.5);
      } else {
        pelvisCal.bone.getWorldPosition(vPelvWorld);
      }
      vPelvRider.copy(vPelvWorld).applyMatrix4(mRiderInv);
      root.position.x += pose.torsoPos.x - vPelvRider.x;
      root.position.y += pose.torsoPos.y - vPelvRider.y;
      root.position.z += pose.torsoPos.z - vPelvRider.z;
      root.updateMatrixWorld(true);
    };

    // External T-pose/A-pose GLB skeletons have a straight bind spine (0° built-in arch),
    // unlike VeloVista's pre-curved procedural spineRest(u) (~0.45 rad kyphosis).
    // Reconstruct a natural convex cycling C-curve (lower back more vertical, upper back flatter)
    // weighted so pelvis -> neckBase chord stays locked with zero shoulder drift.
    const ridingFactor = 1 - pose.offbikeFactor;
    const totalArchRad =
      Math.max(0, 0.60 * ridingFactor + 0.55 * (pose.lumbarRot.x + pose.thoracicRot.x)) *
      ridingFactor;
    const pelvisCounterRad = -0.56 * totalArchRad;
    const lumbarBendRad = 0.52 * totalArchRad;
    const thorBendRad = 0.48 * totalArchRad;

    const applySpineAndClavicles = () => {
      qPelvisCurve.setFromAxisAngle(vXAxis, pelvisCounterRad);
      qTargetWorld.copy(qTorsoDelta).multiply(qPelvisCurve).multiply(pelvisCal.bindWorldQ);
      setBoneRiderRotation('pelvis', qTargetWorld);
      anchorMidHipToTorso();

      qLumbarDelta.setFromEuler(
        eScratch.set(lumbarBendRad, pose.lumbarRot.y, pose.lumbarRot.z, 'XYZ'),
      );
      if (calibrated.lumbar) {
        qTargetWorld
          .copy(qTorsoDelta)
          .multiply(qPelvisCurve)
          .multiply(qLumbarDelta)
          .multiply(calibrated.lumbar.bindWorldQ);
        setBoneRiderRotation('lumbar', qTargetWorld);
      }
      qThorDelta.setFromEuler(
        eScratch.set(thorBendRad, pose.thoracicRot.y, pose.thoracicRot.z, 'XYZ'),
      );
      if (calibrated.thoracic) {
        qTargetWorld
          .copy(qTorsoDelta)
          .multiply(qPelvisCurve)
          .multiply(qLumbarDelta)
          .multiply(qThorDelta)
          .multiply(calibrated.thoracic.bindWorldQ);
        setBoneRiderRotation('thoracic', qTargetWorld);
      }

      for (let i = 0; i < 2; i++) {
        const ap = pose.arms[i];
        const clavSlot: HumanoidBoneSlot = i === 0 ? 'clavicleR' : 'clavicleL';
        swingBoneFromParentCarried(
          clavSlot,
          ap.acromionPos.x - ap.clavicleStartPos.x,
          ap.acromionPos.y - ap.clavicleStartPos.y,
          ap.acromionPos.z - ap.clavicleStartPos.z,
        );
      }
    };

    // Orient pelvis, anchor Mid-HJC (0.5 * (hipR + hipL)) onto pose.torsoPos,
    // apply spine bend/counter-twist, and position clavicles
    // (Mixamo's mixamorigHips sits ~8-10 cm above the true hip sockets, causing saddle offset otherwise!)
    applySpineAndClavicles();

    // Compute palm-centered wrist IK targets so each external GLB's palm center
    // lands directly on the handlebar top / STI hood / dropbar tube rather than overshooting.
    for (let i = 0; i < 2; i++) {
      const ap = pose.arms[i];
      eScratch.set(ap.handRot.x, ap.handRot.y, ap.handRot.z, 'XYZ');
      vGripFwd.copy(vFwd).applyEuler(eScratch).normalize();
      vGripUp.copy(vUp).applyEuler(eScratch);
      vGripUp.addScaledVector(vGripFwd, -vGripUp.dot(vGripFwd));
      if (vGripUp.lengthSq() < 1e-6) {
        vGripUp.set(0, 1, 0);
      }
      vGripUp.normalize();
      vTargetWrists[i]
        .set(ap.handPos.x, ap.handPos.y, ap.handPos.z)
        .addScaledVector(vGripFwd, -extPalmLen[i])
        .addScaledVector(vGripUp, 0.018);
      vPoseWrist.set(ap.wristPos.x, ap.wristPos.y, ap.wristPos.z);
      vTargetWrists[i].lerp(vPoseWrist, pose.offbikeFactor);
    }

    // 2. Auto-reach forward spine lean: if external character's shorter torso/arms prevent reaching
    //    the handlebar wrist targets cleanly, lean the spine forward incrementally with damping
    //    so hands lock onto hoods/drops without over-pitching upright styles below aero styles.
    if (pose.offbikeFactor < 0.5) {
      let totalExtraLean = 0;
      for (let iter = 0; iter < 2; iter++) {
        let maxShortfall = 0;
        for (let i = 0; i < 2; i++) {
          const upperCal = calibrated[i === 0 ? 'upperArmR' : 'upperArmL'];
          if (!upperCal) continue;
          upperCal.bone.updateWorldMatrix(true, false);
          upperCal.bone.getWorldPosition(vA);
          vA.applyMatrix4(mRiderInv);
          const dist = vA.distanceTo(vTargetWrists[i]);
          const maxReach = (extUpperArmLen[i] + extForearmLen[i]) * 0.985;
          if (dist > maxReach) {
            maxShortfall = Math.max(maxShortfall, dist - maxReach);
          }
        }
        if (maxShortfall <= 0.001) break;
        const step = Math.min(
          0.42 - totalExtraLean,
          (maxShortfall / Math.max(0.25, torsoLen)) * 0.78,
        );
        if (step <= 0.001) break;
        totalExtraLean += step;
        qExtraLean.setFromAxisAngle(vXAxis, step);
        qTorsoDelta.premultiply(qExtraLean);
        applySpineAndClavicles();
      }
    }

    // 3. Neck & head in riderGroup frame
    swingBoneToRiderDir(
      'neck',
      pose.neckTopPos.x - pose.neckBasePos.x,
      pose.neckTopPos.y - pose.neckBasePos.y,
      pose.neckTopPos.z - pose.neckBasePos.z,
    );
    if (calibrated.head) {
      qHeadWorld.setFromEuler(
        eScratch.set(
          pose.headGearWorldRot.x,
          pose.headGearWorldRot.y,
          pose.headGearWorldRot.z,
          'XYZ',
        ),
      );
      qTargetWorld.copy(qHeadWorld).multiply(calibrated.head.bindWorldQ);
      setBoneRiderRotation('head', qTargetWorld);
    }

    // 4. Arms: live 2-bone IK from the external GLB's actual shoulder onto exact handlebar wrist target,
    //    followed by forearm/palm-aligned hand orientation
    for (let i = 0; i < 2; i++) {
      const ap = pose.arms[i];
      const upperSlot: HumanoidBoneSlot = i === 0 ? 'upperArmR' : 'upperArmL';
      const elbowSlot: HumanoidBoneSlot = i === 0 ? 'elbowR' : 'elbowL';
      const wristSlot: HumanoidBoneSlot = i === 0 ? 'wristR' : 'wristL';

      const upperCal = calibrated[upperSlot];
      const wristTarget = vTargetWrists[i];
      if (upperCal) {
        upperCal.bone.updateWorldMatrix(true, false);
        upperCal.bone.getWorldPosition(vA);
        vA.applyMatrix4(mRiderInv); // actual GLB shoulder in riderGroup space
        const pole = {
          x: ap.elbowPos.x - (ap.shoulderPos.x + wristTarget.x) * 0.5,
          y: ap.elbowPos.y - (ap.shoulderPos.y + wristTarget.y) * 0.5,
          z: ap.elbowPos.z - (ap.shoulderPos.z + wristTarget.z) * 0.5,
        };
        const solvedElbow = solveArmIK3D(
          { x: vA.x, y: vA.y, z: vA.z },
          { x: wristTarget.x, y: wristTarget.y, z: wristTarget.z },
          extUpperArmLen[i],
          extForearmLen[i],
          pole,
        );
        swingBoneFromParentCarried(
          upperSlot,
          solvedElbow.x - vA.x,
          solvedElbow.y - vA.y,
          solvedElbow.z - vA.z,
        );
        swingBoneFromParentCarried(
          elbowSlot,
          wristTarget.x - solvedElbow.x,
          wristTarget.y - solvedElbow.y,
          wristTarget.z - solvedElbow.z,
        );
      }
      if (calibrated[wristSlot]) {
        // Align T-pose/A-pose hand forward (Middle1 - Hand) onto grip forward (+Z rotated by handRot)
        // while preserving palm-down / inward roll around the brake hood or drop
        eScratch.set(ap.handRot.x, ap.handRot.y, ap.handRot.z, 'XYZ');
        vGripFwd.copy(vFwd).applyEuler(eScratch).normalize();
        vGripUp.copy(vUp).applyEuler(eScratch);
        vGripUp.addScaledVector(vGripFwd, -vGripUp.dot(vGripFwd));
        if (vGripUp.lengthSq() < 1e-6) {
          vGripUp.set(0, 1, 0);
        }
        vGripUp.normalize();
        vGripX.crossVectors(vGripUp, vGripFwd).normalize();
        mBasis.makeBasis(vGripX, vGripUp, vGripFwd);
        qHandWorld.setFromRotationMatrix(mBasis);
        qSwing.copy(qHandWorld).multiply(restHandBasisInv[i]);
        qTargetWorld.copy(qSwing).multiply(calibrated[wristSlot]!.bindWorldQ);
        setBoneRiderRotation(wristSlot, qTargetWorld);

        // Drive 50% axial pronation/supination twist onto optional forearmTwist leaf bone
        const twBone = forearmTwistBones[i];
        const wristCal = calibrated[wristSlot]!;
        if (twBone) {
          const twistSign = i === 0 ? -1 : 1;
          const pronationRad =
            (ap.handRot.z * twistSign * 0.5) * (1 - pose.offbikeFactor);
          const clampedTwist = Math.max(-0.75, Math.min(0.75, pronationRad));
          qFingerCurl.setFromAxisAngle(vUp, clampedTwist);
          twBone.quaternion.copy(forearmTwistBindLocalQ[i]).multiply(qFingerCurl);
          void wristCal;
        }
      }
    }

    // 4b. Automatic finger grip curling modulated by handlebar grip tightness
    if (calibratedFingers.length > 0) {
      const grip = 1 - pose.offbikeFactor;
      const wrap = grip * (0.78 + 0.35 * (pose.gripWrapTightness ?? 0.85));
      for (let f = 0; f < calibratedFingers.length; f++) {
        const cf = calibratedFingers[f];
        let angle: number;
        if (cf.isThumb) {
          const base = cf.level === 1 ? 0.48 : cf.level === 2 ? 0.58 : 0.44;
          angle = 0.1 + wrap * base;
        } else {
          const base = cf.level === 1 ? 0.78 : cf.level === 2 ? 1.08 : 0.88;
          angle = 0.15 + wrap * base;
        }
        qFingerCurl.setFromAxisAngle(cf.localCurlAxis, angle);
        cf.bone.quaternion.copy(cf.bindLocalQ).multiply(qFingerCurl);
      }
    }

    // 5. Legs: live 2-bone IK from the external GLB's actual hip socket onto exact pedal ankle target
    for (let i = 0; i < 2; i++) {
      const lp = pose.legs[i];
      const hipSlot: HumanoidBoneSlot = i === 0 ? 'hipR' : 'hipL';
      const kneeSlot: HumanoidBoneSlot = i === 0 ? 'kneeR' : 'kneeL';
      const ankleSlot: HumanoidBoneSlot = i === 0 ? 'ankleR' : 'ankleL';

      const hipCal = calibrated[hipSlot];
      if (hipCal) {
        hipCal.bone.updateWorldMatrix(true, false);
        hipCal.bone.getWorldPosition(vA);
        vA.applyMatrix4(mRiderInv); // actual GLB hip socket in riderGroup space
        const kneePole = {
          x: lp.kneePos.x - (lp.hipPos.x + lp.anklePos.x) * 0.5,
          y: lp.kneePos.y - (lp.hipPos.y + lp.anklePos.y) * 0.5,
          z: lp.kneePos.z - (lp.hipPos.z + lp.anklePos.z) * 0.5,
        };
        const solvedKnee = solveLegIK3D(
          { x: vA.x, y: vA.y, z: vA.z },
          lp.anklePos,
          extThighLen[i],
          extShinLen[i],
          kneePole,
        );
        orientLegBoneZeroTwist(
          hipSlot,
          solvedKnee.x - vA.x,
          solvedKnee.y - vA.y,
          solvedKnee.z - vA.z,
          vFwd,
        );
        orientLegBoneZeroTwist(
          kneeSlot,
          lp.anklePos.x - solvedKnee.x,
          lp.anklePos.y - solvedKnee.y,
          lp.anklePos.z - solvedKnee.z,
          vFwd,
        );
      }
      if (calibrated[ankleSlot]) {
        qFootWorld.setFromEuler(eScratch.set(lp.footRot.x, lp.footRot.y, lp.footRot.z, 'XYZ'));
        qTargetWorld.copy(qFootWorld).multiply(calibrated[ankleSlot]!.bindWorldQ);
        setBoneRiderRotation(ankleSlot, qTargetWorld);
      }
    }

    root.updateMatrixWorld(true);
    applyMorphs(pose);
    void qSelfWorld;
  };

  return {
    report,
    headBone: bones.head ?? bones.neck ?? null,
    update(pose: RiderPose) {
      if (!isRideableHumanoid) return;
      if (convention === 'velovista') {
        updateVelovista(pose);
      } else {
        updateExternalHumanoid(pose);
      }
    },
    setStature(nextThighM: number, nextShinM: number) {
      if (!autoScale || !isRideableHumanoid || convention === 'velovista' || rawLegLen <= 0.005) {
        return;
      }
      const nextScale = Math.max(0.005, Math.min(200, (nextThighM + nextShinM) / rawLegLen));
      if (Math.abs(nextScale - scaleFactor) < 1e-4) return;
      const ratio = nextScale / scaleFactor;
      root.scale.multiplyScalar(ratio);
      root.updateMatrixWorld(true);
      torsoLen *= ratio;
      extUpperArmLen[0] *= ratio;
      extUpperArmLen[1] *= ratio;
      extForearmLen[0] *= ratio;
      extForearmLen[1] *= ratio;
      extThighLen[0] *= ratio;
      extThighLen[1] *= ratio;
      extShinLen[0] *= ratio;
      extShinLen[1] *= ratio;
      extPalmLen[0] *= ratio;
      extPalmLen[1] *= ratio;
      scaleFactor = nextScale;
      report.scaleFactor = nextScale;
    },
  };
}
