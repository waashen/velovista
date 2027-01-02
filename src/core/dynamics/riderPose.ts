import type { HandGripTarget, RiderStyleProfile } from '../../types/ride';
import { resolveRiderStyle } from '../../data/riderStyles';
import type { ResolvedBikeFit } from './bikeFitSizing';
import {
  angleBetweenDeg,
  clamp01,
  lerp,
  rotateEulerXYZ,
  solveArmIK3D,
  solveLegIK3D,
  vec3,
  type Vec3,
} from './ikMath';

export type RiderPosePreset = 'auto' | 'cruise' | 'climb' | 'climb-stand' | 'sprint' | 'tuck' | 'offbike';

export interface RiderPoseBlendState {
  climbStandFactor: number;
  sprintFactor: number;
  standFactor: number;
  descentTuckFactor: number;
  climbShiftFactor: number;
  offbikeFactor: number;
  cornerDropFactor: number;
  cornerCoastFactor: number;
  cornerCoastCrankAngle: number | null;
}

export function createRiderPoseBlendState(): RiderPoseBlendState {
  return {
    climbStandFactor: 0,
    sprintFactor: 0,
    standFactor: 0,
    descentTuckFactor: 0,
    climbShiftFactor: 0,
    offbikeFactor: 0,
    cornerDropFactor: 0,
    cornerCoastFactor: 0,
    cornerCoastCrankAngle: null,
  };
}

export interface RiderPoseInput {
  crankAngle: number;
  cadenceRpm: number;
  powerW: number;
  ftpW: number;
  gradePct: number;
  leanRad: number;
  elapsedTime: number;
  posture?: RiderPosePreset;
  role?: 'player' | 'ghost' | 'ambient';
  bbPosition: Vec3;
  style?: RiderStyleProfile;
  bikeFit?: ResolvedBikeFit;
}

export interface RiderArmPose {
  side: -1 | 1;
  clavicleStartPos: Vec3;
  clavicleLengthM: number;
  clavicleElevationDeg: number;
  clavicleProtractionDeg: number;
  acromionPos: Vec3;
  scapulaMedPos: Vec3;
  scapulaInfPos: Vec3;
  scapulaUpwardRotDeg: number;
  scapulaProtractionDeg: number;
  shoulderPos: Vec3;
  elbowPos: Vec3;
  wristPos: Vec3;
  wristRot: Vec3;
  handPos: Vec3;
  handRot: Vec3;
  upperMorph: number;
  forearmMorph: number;
}

export interface RiderLegPose {
  side: -1 | 1;
  hipPos: Vec3;
  trochanterPos: Vec3;
  kneePos: Vec3;
  anklePos: Vec3;
  footPos: Vec3;
  footRot: Vec3;
  sockBridgePos: Vec3;
  pedalRotX: number;
  quadMorph: number;
  hamStretchMorph: number;
  calfContractMorph: number;
  calfStretchMorph: number;
}

export interface RiderJointAngles {
  kneeExtensionDeg: number;
  hipAngleDeg: number;
  ankleAngleDeg: number;
  footPitchDeg: number;
  torsoAngleDeg: number;
  torsoYawDeg: number;
  clavicleElevationDeg: number;
  scapulaUpwardRotDeg: number;
  neckExtensionDeg: number;
  spineFlexDeg: number;
  spineTwistDeg: number;
  elbowAngleDeg: number;
  wristAngleDeg: number;
}

export interface RiderPose {
  styleId: string;
  crankLengthM: number;
  saddleCompY: number;
  climbStandFactor: number;
  sprintFactor: number;
  standFactor: number;
  descentTuckFactor: number;
  climbShiftFactor: number;
  offbikeFactor: number;
  cornerDropFactor: number;
  cornerCoastFactor: number;
  effectiveCrankAngle: number;
  leanGroupRotZ: number;
  bikeSwayPosX: number;
  bikeRollRad: number;
  sternumPos: Vec3;
  sacrumPos: Vec3;
  ischialPos: Vec3;
  thoracicDorsalDir: Vec3;
  thoracicSuperiorDir: Vec3;
  torsoPos: Vec3;
  torsoRot: Vec3;
  lumbarRot: Vec3;
  thoracicRot: Vec3;
  breathMorph: number;
  aeroTorsoMorph: number;
  uprightTorsoMorph: number;
  neckBasePos: Vec3;
  neckTopPos: Vec3;
  neckLengthM: number;
  headAnchorPos: Vec3;
  headAnchorRot: Vec3;
  neckPos: Vec3;
  neckRotX: number;
  headGearWorldPos: Vec3;
  headGearWorldRot: Vec3;
  handGrip: HandGripTarget;
  gripWrapTightness: number;
  arms: [RiderArmPose, RiderArmPose];
  legs: [RiderLegPose, RiderLegPose];
  jointAngles: RiderJointAngles;
}

/**
 * Verified bike-local hand contact coordinates and wrist orientations aligned with
 * both standardFrames.ts and dualYAeroFrame.ts handlebar geometry.
 * rotYSign / rotZSign are multiplied by arm side s (-1 right, +1 left).
 */
const GRIP_CONTACTS: Record<
  HandGripTarget,
  {
    xAbs: number;
    y: number;
    z: number;
    rotX: number;
    rotYSign: number;
    rotZSign: number;
    wrapTightness: number;
  }
> = {
  tops: {
    xAbs: 0.146,
    y: 0.878,
    z: 0.425,
    rotX: 0.34,
    rotYSign: 0.12,
    rotZSign: -0.14,
    wrapTightness: 1.0,
  },
  hoods: {
    xAbs: 0.193,
    y: 0.906,
    z: 0.5,
    rotX: -0.06,
    rotYSign: -0.08,
    rotZSign: -1.16,
    wrapTightness: 0.82,
  },
  'aero-hoods': {
    xAbs: 0.188,
    y: 0.906,
    z: 0.514,
    rotX: 0.22,
    rotYSign: -0.14,
    rotZSign: -0.94,
    wrapTightness: 0.74,
  },
  drops: {
    xAbs: 0.204,
    y: 0.744,
    z: 0.482,
    rotX: -0.12,
    rotYSign: -0.06,
    rotZSign: -1.48,
    wrapTightness: 1.0,
  },
};

// Spine rest anchors matching SPINE_LUMBAR_U (0.24) & SPINE_THORACIC_U (0.68) in meshPrimitives.ts
const spineRest = (u: number): Vec3 =>
  vec3(0, 0.245 * u + Math.sin(u * Math.PI) * 0.044, 0.475 * u - Math.sin(u * Math.PI) * 0.012);
const P_LUMBAR = spineRest(0.24);
const P_THORACIC = spineRest(0.68);
const P_THOR_REL_LUMBAR = vec3(
  P_THORACIC.x - P_LUMBAR.x,
  P_THORACIC.y - P_LUMBAR.y,
  P_THORACIC.z - P_LUMBAR.z,
);

// Orthonormal upper-thoracic anatomical basis at u = 0.88 in torso-local frame
const E_SUP = vec3(0, 0.2227, 0.9749); // superior toward C7/head
const E_DORS = vec3(0, 0.9749, -0.2227); // dorsal/posterior toward upper back
const E_VENT = vec3(0, -0.9749, 0.2227); // ventral/anterior toward sternum

/** Parametric dorsal ribcage surface point mirroring refined torsoProfile in meshPrimitives.ts. */
function ribcageDorsalPoint(u: number, phiRad: number, side: -1 | 1, outOffset: number): Vec3 {
  const center = spineRest(u);
  const pPrev = spineRest(Math.max(0, u - 0.02));
  const pNext = spineRest(Math.min(1, u + 0.02));
  const ty = pNext.y - pPrev.y;
  const tz = pNext.z - pPrev.z;
  const tLen = Math.hypot(ty, tz) || 1;
  const dorsY = tz / tLen;
  const dorsZ = -ty / tLen;

  let halfX: number;
  if (u < 0.28) {
    const t = u / 0.28;
    halfX = 0.115 + 0.023 * (0.5 + 0.5 * Math.cos(t * Math.PI));
  } else if (u < 0.82) {
    const t = (u - 0.28) / 0.54;
    halfX = 0.115 + Math.sin(Math.min(1, t) * Math.PI * 0.5) * 0.029;
  } else {
    const t = Math.min(1, (u - 0.82) / 0.16);
    const s = t * t * (3 - 2 * t);
    halfX = 0.144 - s * 0.072;
  }

  const baseDepth =
    u < 0.78
      ? 0.088 + Math.sin(Math.min(1, u / 0.78) * Math.PI * 0.78) * 0.032
      : 0.106 - ((u - 0.78) / 0.22) * 0.034;
  const dorsalR = baseDepth * 0.96 + outOffset;
  const xR = halfX + outOffset;
  const cosT = side * Math.sin(phiRad);
  const sinT = Math.cos(phiRad);

  return vec3(
    center.x + cosT * xR,
    center.y + dorsY * sinT * dorsalR,
    center.z + dorsZ * sinT * dorsalR,
  );
}

/**
 * Pure TypeScript biomechanics solver producing a complete RiderPose
 * from rider telemetry, style archetype, and bike bottom-bracket anchor.
 */
export function solveRiderPose(
  blendState: RiderPoseBlendState,
  dt: number,
  input: RiderPoseInput,
): RiderPose {
  const {
    crankAngle,
    cadenceRpm,
    powerW,
    ftpW,
    gradePct,
    leanRad,
    elapsedTime,
    posture = 'auto',
    role = 'player',
    bbPosition,
    bikeFit,
  } = input;
  const style = input.style ?? resolveRiderStyle();
  const gripTable = bikeFit?.gripContacts ?? GRIP_CONTACTS;
  const thighLen = bikeFit?.thighLengthM ?? style.thighLengthM;
  const shinLen = bikeFit?.shinLengthM ?? style.shinLengthM;
  const upperArmLen = bikeFit?.upperArmLenM ?? 0.291;
  const forearmLen = bikeFit?.forearmLenM ?? 0.257;
  const torsoScale = bikeFit?.torsoScale ?? 1;
  const footScale = bikeFit?.legScale ?? 1;
  const bbYDelta = bikeFit ? bikeFit.bbY - 0.268 : 0;
  const fitSaddleDeltaY = bikeFit?.saddleDeltaY ?? 0;
  const fitSaddleDeltaZ = bikeFit?.saddleDeltaZ ?? 0;

  // 1. Posture blend state
  let targetClimbStand = 0;
  let targetSprint = 0;
  let targetTuck = 0;
  let targetClimb = 0;
  let targetOffbike = 0;

  if (posture === 'cruise') {
    // Seated baseline
  } else if (posture === 'climb') {
    targetClimb = 1;
  } else if (posture === 'climb-stand') {
    targetClimbStand = 1;
  } else if (posture === 'sprint') {
    targetSprint = 1;
  } else if (posture === 'tuck') {
    targetTuck = 1;
  } else if (posture === 'offbike') {
    targetOffbike = 1;
  } else {
    const isSteepClimbStand = gradePct > 7.5 && cadenceRpm > 42 && role !== 'ambient';
    const isFlatSprint =
      gradePct <= 7.5 && powerW > ftpW * style.standPowerRatio && cadenceRpm > 42 && role !== 'ambient';
    targetClimbStand = isSteepClimbStand ? 1 : 0;
    targetSprint = !isSteepClimbStand && isFlatSprint ? 1 : 0;
    const prevTotalStand = clamp01(blendState.climbStandFactor + blendState.sprintFactor);
    targetTuck = gradePct < -3.0 && prevTotalStand < 0.2 ? clamp01((-gradePct - 3.0) / 5.0) : 0;
    targetClimb =
      !isSteepClimbStand && !isFlatSprint && gradePct > 3.0 && prevTotalStand < 0.3
        ? clamp01((gradePct - 3.0) / 6.0)
        : 0;
  }

  const blend = dt >= 0.5 ? 1 : Math.min(1, dt * 5.5);
  blendState.climbStandFactor += (targetClimbStand - blendState.climbStandFactor) * blend;
  blendState.sprintFactor += (targetSprint - blendState.sprintFactor) * blend;
  blendState.descentTuckFactor += (targetTuck - blendState.descentTuckFactor) * blend;
  blendState.climbShiftFactor += (targetClimb - blendState.climbShiftFactor) * blend;
  blendState.offbikeFactor += (targetOffbike - blendState.offbikeFactor) * blend;

  const climbStandFactor = blendState.climbStandFactor;
  const sprintFactor = blendState.sprintFactor;
  const standFactor = clamp01(climbStandFactor + sprintFactor);
  blendState.standFactor = standFactor;
  const descentTuckFactor = blendState.descentTuckFactor;
  const climbShiftFactor = blendState.climbShiftFactor;
  const ob = blendState.offbikeFactor;

  // 1b. Dynamic cornering posture factors (knee flare, drops/lower CG, counter-lean, descending coast)
  const cornerIntensity = clamp01((Math.abs(leanRad) - 0.08) / 0.28) * (1 - ob);
  const leanSide = leanRad === 0 ? 0 : -Math.sign(leanRad); // +1 left (+X), -1 right (-X)
  const targetCornerDrop =
    posture === 'auto'
      ? clamp01((Math.abs(leanRad) - 0.14) / 0.22) * (1 - standFactor) * (1 - ob)
      : 0;
  blendState.cornerDropFactor += (targetCornerDrop - blendState.cornerDropFactor) * blend;
  const cornerDropFactor = blendState.cornerDropFactor;

  const wantCornerCoast =
    posture === 'auto' &&
    ob < 0.05 &&
    cadenceRpm <= 0.5 &&
    gradePct < -1.0 &&
    Math.abs(leanRad) > 0.06;
  const targetCornerCoast = wantCornerCoast ? 1 : 0;
  if (wantCornerCoast) {
    // s = -1 is right leg (-X), s = +1 is left leg (+X); crank = PI drops right/outside on left turn (leanRad < 0)
    const targetCornerCrank = leanRad < 0 ? Math.PI : 0;
    if (blendState.cornerCoastCrankAngle === null) {
      blendState.cornerCoastCrankAngle = crankAngle;
    }
    const diff = Math.atan2(
      Math.sin(targetCornerCrank - blendState.cornerCoastCrankAngle),
      Math.cos(targetCornerCrank - blendState.cornerCoastCrankAngle),
    );
    blendState.cornerCoastCrankAngle += diff * (dt >= 0.5 ? 1 : Math.min(1, dt * 6));
  }
  blendState.cornerCoastFactor += (targetCornerCoast - blendState.cornerCoastFactor) * blend;

  let effectiveCrankAngle = crankAngle;
  if (blendState.cornerCoastFactor > 0.001 && blendState.cornerCoastCrankAngle !== null) {
    const deltaFromLive = Math.atan2(
      Math.sin(blendState.cornerCoastCrankAngle - crankAngle),
      Math.cos(blendState.cornerCoastCrankAngle - crankAngle),
    );
    effectiveCrankAngle = crankAngle + deltaFromLive * blendState.cornerCoastFactor;
  } else {
    blendState.cornerCoastCrankAngle = null;
  }

  // 2. Bike sway & pelvis position (with automatic short-crank saddle compensation)
  // Standing climb: moderate rhythmic sway (~4–6°), upright tall hips over BB/saddle nose.
  // True bunch sprint: violent lateral bike whip (~8–12°+) under a low, forward, centered rider.
  const climbStandSwayNorm = style.climbStandSwayAmpRad / 0.085;
  const sprintSwayNorm = style.sprintSwayAmpRad / 0.175;
  // Peak lateral bike lean opposite the pushing foot right at the bottom of the downstroke (~5:40-6:00 BDC):
  // Left BDC (a = 0) -> bikeRoll > 0 (top of bike swings right -X); Right BDC (a = PI) -> bikeRoll < 0 (swings left +X).
  const standSwayWave = Math.cos(effectiveCrankAngle + 0.18);
  const standCounterWave = -standSwayWave; // +1 at Right BDC (bike whipped left +X), -1 at Left BDC (bike whipped right -X)
  const bikeRoll =
    standSwayWave *
      (style.climbStandSwayAmpRad * climbStandFactor + style.sprintSwayAmpRad * sprintFactor) *
      (1 - ob) +
    0.04 * ob;
  const cosB = Math.cos(bikeRoll);
  const sinB = Math.sin(bikeRoll);

  const saddleCompY = 0.172 - style.crankLengthM + style.saddleHeightOffsetM + fitSaddleDeltaY;
  const offbikeHipY = 0.056 + (thighLen + shinLen) * 0.978;
  // Osteological Mid-HJC sits +55 mm above the 0.970 m saddle deck (72 mm BB drop, 180 cm Size M)
  const hipBaseY =
    1.025 +
    saddleCompY +
    bbYDelta +
    0.021 * climbStandFactor +
    0.004 * sprintFactor -
    0.014 * descentTuckFactor -
    0.008 * cornerDropFactor;
  const hipBaseZ =
    -0.258 +
    fitSaddleDeltaZ +
    style.hipForeAftOffsetM +
    style.climbHipShiftZ * climbShiftFactor +
    style.tuckHipShiftZ * descentTuckFactor +
    0.205 * climbStandFactor +
    0.272 * sprintFactor +
    Math.cos(effectiveCrankAngle * 2) * 0.02 * sprintFactor * (1 - ob);
  const rockX =
    (Math.sin(effectiveCrankAngle) * 0.012 * (1 - standFactor) +
      standSwayWave * (0.032 * climbStandFactor + 0.014 * sprintFactor)) *
    style.pelvicRockScale *
    (1 - ob);

  // Coupled anterior pelvic tilt / yaw / physiological BDC hip-drop obliquity
  const cruiseBias = clamp01(1 - standFactor - descentTuckFactor - climbShiftFactor);
  const pitchOffset =
    style.cruiseTorsoPitchOffsetRad * cruiseBias +
    style.climbTorsoPitchOffsetRad * climbShiftFactor +
    style.climbStandTorsoPitchOffsetRad * climbStandFactor +
    style.sprintTorsoPitchOffsetRad * sprintFactor +
    style.tuckTorsoPitchOffsetRad * descentTuckFactor;
  const rideTorsoPitch =
    0.02 +
    0.13 * descentTuckFactor +
    0.075 * cornerDropFactor -
    0.06 * climbShiftFactor -
    0.1 * climbStandFactor +
    0.135 * sprintFactor +
    Math.cos(effectiveCrankAngle * 2) * (0.012 * climbStandFactor + 0.02 * sprintFactor) * (1 - ob) +
    pitchOffset * 0.7;

  // Keep torso & head tightly centered over travel line during high-whip bunch sprints
  // Subtle outside hip weight shift when leaning hard into corners
  const rideTorsoX =
    rockX * (0.48 * (1 - sprintFactor) + 0.2 * sprintFactor) +
    Math.sign(leanRad) * cornerIntensity * 0.014;
  const rideTorsoY =
    hipBaseY +
    Math.sin(effectiveCrankAngle * 2) * (0.008 * climbStandFactor + 0.014 * sprintFactor) * (1 - ob);
  const rideTorsoZ = hipBaseZ;
  const rideTorsoYaw =
    standCounterWave *
    (0.024 * climbStandSwayNorm * climbStandFactor + 0.048 * sprintSwayNorm * sprintFactor) *
    (1 - ob);
  const rideTorsoRoll =
    (standCounterWave *
      ((0.026 + 0.012 * climbStandSwayNorm) * climbStandFactor +
        (0.042 + 0.018 * sprintSwayNorm) * sprintFactor) -
      Math.cos(effectiveCrankAngle) * 0.042 * (1 - standFactor)) *
      style.pelvicRockScale *
      (1 - ob) -
    leanRad * 0.06 * (1 - ob);

  // Genuine 3-bone spine bend, counter-twist & lateral flex (Pelvis -> Lumbar -> Thoracic)
  const aeroStyleExtra = Math.max(0, 0.17 - style.shoulderWidthM) * 4.2;
  const rideLumbarX =
    0.035 * cruiseBias -
    0.04 * climbShiftFactor -
    0.1 * climbStandFactor +
    (0.09 + Math.cos(effectiveCrankAngle * 2) * 0.015) * sprintFactor +
    0.05 * descentTuckFactor +
    0.04 * cornerDropFactor +
    aeroStyleExtra * 0.4 * cruiseBias;
  const rideThoracicX =
    0.065 * cruiseBias -
    0.04 * climbShiftFactor -
    0.1 * climbStandFactor +
    (0.125 + Math.cos(effectiveCrankAngle * 2) * 0.025) * sprintFactor +
    0.16 * descentTuckFactor +
    0.07 * cornerDropFactor +
    aeroStyleExtra * 0.6 * cruiseBias;

  const seatedWave = Math.sin(effectiveCrankAngle);
  const twistWave = lerp(seatedWave, standCounterWave, standFactor);
  const lateralCounterWave = lerp(-seatedWave, standCounterWave, standFactor);
  const twistAmp =
    (0.016 * cruiseBias +
      0.048 * climbStandSwayNorm * climbStandFactor +
      0.085 * sprintSwayNorm * sprintFactor) *
    (1 - ob);
  const bendAmp =
    (0.012 * cruiseBias +
      0.028 * climbStandSwayNorm * climbStandFactor +
      0.052 * sprintSwayNorm * sprintFactor) *
    style.pelvicRockScale *
    (1 - ob);

  const lumbarRot = vec3(
    lerp(rideLumbarX, -0.16, ob),
    lerp(twistWave * twistAmp * 0.45, 0, ob),
    lerp(lateralCounterWave * bendAmp * 0.45 - leanRad * 0.05, 0, ob),
  );
  const thoracicRot = vec3(
    lerp(rideThoracicX, -0.14, ob),
    lerp(twistWave * twistAmp * 0.72, -0.02, ob),
    lerp(lateralCounterWave * bendAmp * 0.65 - leanRad * 0.06, 0, ob),
  );

  const torsoPos = vec3(
    lerp(rideTorsoX, 0.32, ob),
    lerp(rideTorsoY, offbikeHipY, ob),
    lerp(rideTorsoZ, -0.075, ob),
  );
  const torsoRot = vec3(
    lerp(rideTorsoPitch, -0.82, ob),
    lerp(rideTorsoYaw, 0, ob),
    lerp(rideTorsoRoll, 0, ob),
  );

  // Rigid-body pelvis FK helpers matching pelvisFrame (Mid-HJC origin)
  const transformPelvisPoint = (pLocal: Vec3): Vec3 => {
    const r = rotateEulerXYZ(pLocal, torsoRot.x, torsoRot.y, torsoRot.z);
    return vec3(r.x + torsoPos.x, r.y + torsoPos.y, r.z + torsoPos.z);
  };
  // L5-S1 dorsal sacral base: spineRest(0.12) + 0.025 * dorsal -> stands posterior (+71mm Y, -22mm Z) off-bike
  const sacrumPos = transformPelvisPoint(vec3(0, 0.065, 0.037));
  const ischialPos = transformPelvisPoint(vec3(0, -0.05, -0.032));

  // Exact forward kinematics through Pelvis -> Lumbar -> Thoracic matching SkinnedMesh bone chain
  const rotateThoracicVec = (v: Vec3): Vec3 => {
    const rT = rotateEulerXYZ(v, thoracicRot.x, thoracicRot.y, thoracicRot.z);
    const rL = rotateEulerXYZ(rT, lumbarRot.x, lumbarRot.y, lumbarRot.z);
    return rotateEulerXYZ(rL, torsoRot.x, torsoRot.y, torsoRot.z);
  };
  const transformThoracicPoint = (pLocal: Vec3): Vec3 => {
    const scaled =
      torsoScale === 1
        ? pLocal
        : vec3(pLocal.x, pLocal.y * torsoScale, pLocal.z * torsoScale);
    const sLumbar =
      torsoScale === 1
        ? P_LUMBAR
        : vec3(P_LUMBAR.x, P_LUMBAR.y * torsoScale, P_LUMBAR.z * torsoScale);
    const sThorRel =
      torsoScale === 1
        ? P_THOR_REL_LUMBAR
        : vec3(
            P_THOR_REL_LUMBAR.x,
            P_THOR_REL_LUMBAR.y * torsoScale,
            P_THOR_REL_LUMBAR.z * torsoScale,
          );
    const sThor =
      torsoScale === 1
        ? P_THORACIC
        : vec3(P_THORACIC.x, P_THORACIC.y * torsoScale, P_THORACIC.z * torsoScale);
    const dT = vec3(scaled.x - sThor.x, scaled.y - sThor.y, scaled.z - sThor.z);
    const inLumbar = rotateEulerXYZ(dT, thoracicRot.x, thoracicRot.y, thoracicRot.z);
    const dL = vec3(
      inLumbar.x + sThorRel.x,
      inLumbar.y + sThorRel.y,
      inLumbar.z + sThorRel.z,
    );
    const inPelvis = rotateEulerXYZ(dL, lumbarRot.x, lumbarRot.y, lumbarRot.z);
    const pPelvis = vec3(
      inPelvis.x + sLumbar.x,
      inPelvis.y + sLumbar.y,
      inPelvis.z + sLumbar.z,
    );
    const inWorld = rotateEulerXYZ(pPelvis, torsoRot.x, torsoRot.y, torsoRot.z);
    return vec3(inWorld.x + torsoPos.x, inWorld.y + torsoPos.y, inWorld.z + torsoPos.z);
  };

  // 3. Breathing & posture-driven upper-torso / chest / trapezius morphs
  const ftpNorm = clamp01(powerW / Math.max(100, ftpW));
  const effort = cadenceRpm > 5 ? Math.max(0.35, Math.min(1.55, powerW / Math.max(80, ftpW))) : 0.15;
  const breathRate = 2.2 + 3.2 * ftpNorm;
  const breathMorph = (0.5 + 0.5 * Math.sin(elapsedTime * breathRate)) * (0.28 + 0.62 * ftpNorm);
  const aeroTorsoMorph = clamp01(
    (sprintFactor * 0.9 + descentTuckFactor * 0.85 + Math.max(0, 0.17 - style.shoulderWidthM) * 26) *
      (1 - ob),
  );
  const uprightTorsoMorph = clamp01(climbStandFactor * 0.72 + ob);

  // 4. Articulated 2-joint cervical neck (dorsal C7/T1 -> occiput -> skull center)
  // Positioned flush along the dorsal upper-back wall so flat postures flow smoothly forward
  const thoracicDorsalDir = rotateThoracicVec(E_DORS);
  const thoracicSuperiorDir = rotateThoracicVec(E_SUP);

  const neckLengthM = 0.095;
  const neckBaseLocal = vec3(0, 0.2593, 0.4455); // spineRest(0.94) + 0.020*E_DORS + 0.006*E_SUP
  const neckBasePos = transformThoracicPoint(neckBaseLocal);

  const headTuckBlend = Math.max(
    descentTuckFactor,
    cruiseBias * 0.85,
    climbStandFactor * 0.35,
    sprintFactor * 0.9,
  );
  const styleCervicalAdj =
    Math.max(-0.08, Math.min(0.14, (-style.headTuckOffsetY * 2.2 + style.headTuckOffsetZ * 1.6) * headTuckBlend));
  // Cervical neck pitch calibrated to preserve natural mentocervical angle across postures
  // (Stand 48°, Climb 51°, Cruise 55°, Aero Tuck 64°, Sprint 65°, Off-Bike 3.4° from vertical)
  const cervicalPitchRad = lerp(
    Math.max(
      0.55,
      Math.min(
        1.19,
        0.96 -
          0.12 * climbStandFactor -
          0.07 * climbShiftFactor +
          0.18 * sprintFactor +
          0.16 * descentTuckFactor +
          styleCervicalAdj,
      ),
    ),
    0.06,
    ob,
  );
  const cervicalYawRad = lerp(rideTorsoYaw * 0.3 - leanRad * 0.24, -0.04, ob);
  const cervicalRollRad = lerp(rideTorsoRoll * 0.25 - leanRad * 0.18, 0, ob);

  const rawNx = Math.sin(cervicalYawRad) * Math.sin(cervicalPitchRad) - Math.sin(cervicalRollRad) * 0.2;
  const rawNy = Math.cos(cervicalPitchRad);
  const rawNz = Math.cos(cervicalYawRad) * Math.sin(cervicalPitchRad);
  const rawNLen = Math.hypot(rawNx, rawNy, rawNz) || 1;
  const neckTopPos = vec3(
    neckBasePos.x + (rawNx / rawNLen) * neckLengthM,
    neckBasePos.y + (rawNy / rawNLen) * neckLengthM,
    neckBasePos.z + (rawNz / rawNLen) * neckLengthM,
  );

  // Coupled head/face downward pitch (Stand +27.5°, Climb +27°, Cruise +29°, Aero Tuck +36.5°, Sprint +38°, Off-Bike 0°)
  // preserving natural mentocervical angle with clear chin-to-collar spacing across all styles & postures.
  const headRotX = lerp(
    Math.max(
      0.38,
      Math.min(
        0.675,
        0.51 -
          0.04 * climbShiftFactor -
          0.03 * climbStandFactor +
          0.15 * sprintFactor +
          0.13 * descentTuckFactor +
          styleCervicalAdj * 0.55,
      ),
    ),
    0,
    ob,
  );
  const headRotY = lerp(-leanRad * 0.45 + rideTorsoYaw * 0.12, -0.08, ob);
  const headRotZ = lerp(-leanRad * 0.62 + rideTorsoRoll * 0.15, 0, ob);
  const headGearWorldRot = vec3(headRotX, headRotY, headRotZ);

  const skullOff = rotateEulerXYZ(vec3(0, 0.044, 0.012), headRotX, headRotY, headRotZ);
  const headGearWorldPos = vec3(
    neckTopPos.x + skullOff.x,
    neckTopPos.y + skullOff.y,
    neckTopPos.z + skullOff.z,
  );
  const headAnchorPos = headGearWorldPos;
  const headAnchorRot = headGearWorldRot;
  const neckPos = neckBasePos;
  const neckRotX = cervicalPitchRad;

  // 5. 3-Bone / 4-Joint Shoulder Complex: Ventral SC -> Clavicle -> AC roof -> ST Scapula -> GH socket -> 2-Bone Arm IK
  const scLocal = vec3(0, 0.185, 0.424); // spineRest(0.88) + 0.048*E_VENT (anterior manubrium)
  const sternumPos = transformThoracicPoint(scLocal);

  const cruiseG = gripTable[style.cruiseGrip];
  const climbGripId: HandGripTarget = style.climbGrip ?? 'tops';
  const climbG = gripTable[climbGripId];
  const climbStandG = gripTable.hoods;
  const sprintG = gripTable.drops;
  const tuckG = gripTable[style.tuckGrip];

  const gripWeightSum = Math.max(
    0.001,
    cruiseBias + climbShiftFactor + climbStandFactor + sprintFactor + descentTuckFactor,
  );
  const wCruise = cruiseBias / gripWeightSum;
  const wClimb = climbShiftFactor / gripWeightSum;
  const wClimbStand = climbStandFactor / gripWeightSum;
  const wSprint = sprintFactor / gripWeightSum;
  const wTuck = descentTuckFactor / gripWeightSum;

  const targetGripXAbs = lerp(
    cruiseG.xAbs * wCruise +
      climbG.xAbs * wClimb +
      climbStandG.xAbs * wClimbStand +
      sprintG.xAbs * wSprint +
      tuckG.xAbs * wTuck,
    sprintG.xAbs,
    cornerDropFactor,
  );
  const targetGripY = lerp(
    cruiseG.y * wCruise +
      climbG.y * wClimb +
      climbStandG.y * wClimbStand +
      sprintG.y * wSprint +
      tuckG.y * wTuck,
    sprintG.y,
    cornerDropFactor,
  );
  const targetGripZ = lerp(
    cruiseG.z * wCruise +
      climbG.z * wClimb +
      climbStandG.z * wClimbStand +
      sprintG.z * wSprint +
      tuckG.z * wTuck,
    sprintG.z,
    cornerDropFactor,
  );
  const targetGripRotX = lerp(
    cruiseG.rotX * wCruise +
      climbG.rotX * wClimb +
      climbStandG.rotX * wClimbStand +
      sprintG.rotX * wSprint +
      tuckG.rotX * wTuck,
    sprintG.rotX,
    cornerDropFactor,
  );
  const targetGripRotYSign = lerp(
    cruiseG.rotYSign * wCruise +
      climbG.rotYSign * wClimb +
      climbStandG.rotYSign * wClimbStand +
      sprintG.rotYSign * wSprint +
      tuckG.rotYSign * wTuck,
    sprintG.rotYSign,
    cornerDropFactor,
  );
  const targetGripRotZSign = lerp(
    cruiseG.rotZSign * wCruise +
      climbG.rotZSign * wClimb +
      climbStandG.rotZSign * wClimbStand +
      sprintG.rotZSign * wSprint +
      tuckG.rotZSign * wTuck,
    sprintG.rotZSign,
    cornerDropFactor,
  );
  const targetWrapTightness = lerp(
    cruiseG.wrapTightness * wCruise +
      climbG.wrapTightness * wClimb +
      climbStandG.wrapTightness * wClimbStand +
      sprintG.wrapTightness * wSprint +
      tuckG.wrapTightness * wTuck,
    sprintG.wrapTightness,
    cornerDropFactor,
  );

  const handGrip: HandGripTarget =
    cornerDropFactor > 0.5 || wSprint + (style.tuckGrip === 'drops' ? wTuck : 0) > 0.5
      ? 'drops'
      : wClimb > 0.5 && climbGripId === 'tops'
        ? 'tops'
        : (style.cruiseGrip === 'aero-hoods' ? wCruise : 0) +
              (style.tuckGrip === 'aero-hoods' ? wTuck : 0) >
            0.5
          ? 'aero-hoods'
          : 'hoods';
  const gripWrapTightness = lerp(targetWrapTightness, 0, ob);

  const clavicleLengthM = Math.max(0.145, style.shoulderWidthM - 0.004);

  const buildArm = (s: -1 | 1): RiderArmPose => {
    // Joint 1: Sternoclavicular (SC) anchored on anterior manubrium
    const clavicleStartPos = transformThoracicPoint(vec3(s * 0.02, scLocal.y, scLocal.z));

    // True anatomical SC elevation (+E_SUP superior) & protraction (+E_VENT anterior)
    // Relax/depress shoulders in Stand posture (never shrug!) while keeping slight natural sway
    const pullWave = lerp(Math.sin(effectiveCrankAngle), standCounterWave, standFactor);
    const pullSign = -s * pullWave;
    const elevRad =
      (0.05 -
        0.19 * climbStandFactor +
        pullSign *
          (0.05 * climbStandFactor * climbStandSwayNorm +
            0.12 * sprintFactor * sprintSwayNorm +
            0.03 * climbShiftFactor) +
        Math.max(0, -style.shoulderDropM) *
          3.8 *
          Math.max(0, 1 - climbStandFactor * 0.95 - sprintFactor * 0.5) +
        0.07 * descentTuckFactor) *
        (1 - ob) -
      0.1 * ob;
    const protractRad =
      (-pullSign *
        (0.05 * climbStandFactor * climbStandSwayNorm + 0.13 * sprintFactor * sprintSwayNorm) +
        (Math.max(0, 0.176 - style.shoulderWidthM) * 4.5 +
          Math.max(0, -style.shoulderDropM) * 3.2) *
          (1 - climbStandFactor * 0.65) +
        0.12 * sprintFactor +
        0.1 * descentTuckFactor +
        0.04 * climbStandFactor) *
        (1 - ob) -
      0.08 * ob;

    // Neutral resting clavicle sweeps posteriorly at -0.34 rad (-19.5°) from SC to AC
    const horizRad = -0.34 + protractRad;
    const cLat = s * Math.cos(elevRad) * Math.cos(horizRad);
    const cSup = Math.sin(elevRad);
    const cVent = Math.cos(elevRad) * Math.sin(horizRad);
    const clavLocal = vec3(
      cLat * clavicleLengthM,
      (cSup * E_SUP.y + cVent * E_VENT.y) * clavicleLengthM,
      (cSup * E_SUP.z + cVent * E_VENT.z) * clavicleLengthM,
    );
    const clavWorld = rotateThoracicVec(clavLocal);

    // Joint 2: Acromioclavicular (AC) bony roof at lateral clavicle end
    const acromionPos = vec3(
      clavicleStartPos.x + clavWorld.x,
      clavicleStartPos.y + clavWorld.y,
      clavicleStartPos.z + clavWorld.z,
    );

    const lx = s * targetGripXAbs;
    const ly = targetGripY;
    const lz = targetGripZ;
    const rHandX = lx * cosB - ly * sinB;
    const rHandY = lx * sinB + ly * cosB;
    const rHandZ = lz;

    const handPos = vec3(
      lerp(rHandX, s === 1 ? 0.455 : 0.132, ob),
      lerp(rHandY, s === 1 ? offbikeHipY + 0.125 : offbikeHipY + 0.035, ob),
      lerp(rHandZ, s === 1 ? -0.055 : -0.048, ob),
    );

    const handRot = vec3(
      lerp(targetGripRotX, s === 1 ? 1.15 : 1.45, ob),
      lerp(s * targetGripRotYSign, s === 1 ? -0.35 : 0.12, ob),
      lerp(s * targetGripRotZSign + bikeRoll, s === 1 ? 0.45 : 0.16, ob),
    );

    // Radiocarpal wrist joint offset 26 mm behind the palm center along hand local -Z
    const wristOff = rotateEulerXYZ(vec3(0, 0.002, -0.026), handRot.x, handRot.y, handRot.z);
    const wristPos = vec3(
      handPos.x + wristOff.x,
      handPos.y + wristOff.y,
      handPos.z + wristOff.z,
    );

    // Joint 3: Glenohumeral (GH) socket offset inferior/anterior/medial to AC roof + 2:1 scapulohumeral rhythm
    const reachX = wristPos.x - acromionPos.x;
    const reachY = wristPos.y - acromionPos.y;
    const reachZ = wristPos.z - acromionPos.z;
    const reachLen = Math.hypot(reachX, reachY, reachZ) || 1;
    const cosArmElev = Math.max(
      -1,
      Math.min(
        1,
        -(
          (reachX / reachLen) * thoracicSuperiorDir.x +
          (reachY / reachLen) * thoracicSuperiorDir.y +
          (reachZ / reachLen) * thoracicSuperiorDir.z
        ),
      ),
    );
    const humeralElevRad = Math.acos(cosArmElev);
    const scapulaUpwardRotRad = Math.max(0.04, Math.min(0.54, (humeralElevRad - 0.3) * 0.34));

    const aRot = 0.35 * scapulaUpwardRotRad;
    const rLat0 = -0.006;
    const rSup0 = -0.024;
    const rVent = 0.01;
    const rotLat = rLat0 * Math.cos(aRot) - rSup0 * Math.sin(aRot);
    const rotSup = rLat0 * Math.sin(aRot) + rSup0 * Math.cos(aRot);
    const ghOffLocal = vec3(
      s * rotLat,
      rotSup * E_SUP.y + rVent * E_VENT.y,
      rotSup * E_SUP.z + rVent * E_VENT.z,
    );
    const ghOffWorld = rotateThoracicVec(ghOffLocal);
    const shoulderPos = vec3(
      acromionPos.x + ghOffWorld.x,
      acromionPos.y + ghOffWorld.y,
      acromionPos.z + ghOffWorld.z,
    );

    // Joint 4: Scapulothoracic (ST) gliding blade anchored on curved dorsal ribcage
    const uShift = elevRad * 0.16;
    const phiMed = Math.max(0.18, Math.min(0.68, 0.28 + protractRad * 0.65));
    const uMed = Math.max(0.68, Math.min(0.84, 0.76 + uShift));
    const uInf = Math.max(0.5, Math.min(0.68, 0.56 + uShift + Math.sin(scapulaUpwardRotRad) * 0.06));
    const phiInf = Math.max(0.22, Math.min(0.92, phiMed + 0.06 + Math.sin(scapulaUpwardRotRad) * 0.42));
    const scapulaMedPos = transformThoracicPoint(ribcageDorsalPoint(uMed, phiMed, s, 0.002));
    const scapulaInfPos = transformThoracicPoint(ribcageDorsalPoint(uInf, phiInf, s, 0.002));

    const poleDir = vec3(
      lerp(
        s * (style.elbowFlareX + 0.06 * climbStandFactor + 0.28 * sprintFactor),
        s === 1 ? 0.88 : -0.65,
        ob,
      ),
      lerp(style.elbowPoleY, s === 1 ? -0.15 : -0.35, ob),
      lerp(-0.58, s === 1 ? -0.35 : -0.68, ob),
    );
    const elbowPos = solveArmIK3D(shoulderPos, wristPos, upperArmLen, forearmLen, poleDir);

    const wristRot = vec3(
      lerp(handRot.x * 0.82, handRot.x * 0.9, ob),
      handRot.y,
      handRot.z,
    );

    const pullPhase = Math.max(0, pullSign);
    const upperMorph = clamp01(
      (0.18 + 0.25 * effort + standFactor * (0.35 + 0.55 * pullPhase)) * (1 - ob) + 0.18 * ob,
    );

    return {
      side: s,
      clavicleStartPos,
      clavicleLengthM,
      clavicleElevationDeg: Math.round(((elevRad * 180) / Math.PI) * 10) / 10,
      clavicleProtractionDeg: Math.round(((protractRad * 180) / Math.PI) * 10) / 10,
      acromionPos,
      scapulaMedPos,
      scapulaInfPos,
      scapulaUpwardRotDeg: Math.round(((scapulaUpwardRotRad * 180) / Math.PI) * 10) / 10,
      scapulaProtractionDeg: Math.round(((protractRad * 180) / Math.PI) * 10) / 10,
      shoulderPos,
      elbowPos,
      wristPos,
      wristRot,
      handPos,
      handRot,
      upperMorph,
      forearmMorph: upperMorph,
    };
  };

  const arms: [RiderArmPose, RiderArmPose] = [buildArm(-1), buildArm(1)];

  // 6. Legs (crank length, ankling, pelvic rock & cleat rotation)
  const buildLeg = (s: -1 | 1): RiderLegPose => {
    const a = s === -1 ? effectiveCrankAngle : effectiveCrankAngle + Math.PI;
    const crankR = style.crankLengthM;
    const rawPedalX = s * 0.106;
    const rawPedalY = bbPosition.y + Math.cos(a) * crankR + 0.01;
    const rawPedalZ = bbPosition.z + Math.sin(a) * crankR;

    const ankPhase = a - style.anklingPhaseRad;
    const rShoePitch =
      style.anklingMeanRad -
      style.anklingAmpRad * Math.cos(ankPhase) +
      0.05 * Math.sin(2 * ankPhase) +
      style.standAnkleBoostRad * standFactor;
    const pedalRotX = lerp(rShoePitch, 0, ob) - effectiveCrankAngle;

    const rPedalX = rawPedalX * cosB - rawPedalY * sinB;
    const rShoePosY = rawPedalX * sinB + rawPedalY * cosB;

    const footPos = vec3(
      lerp(rPedalX, 0.32 + s * 0.112, ob),
      lerp(rShoePosY, 0.008, ob),
      lerp(rawPedalZ, 0.042, ob),
    );
    const footRot = vec3(lerp(rShoePitch, 0, ob), lerp(0, s * 0.1, ob), lerp(bikeRoll, 0, ob));

    const ankleOff = rotateEulerXYZ(
      vec3(0, 0.062 * footScale, -0.124 * footScale),
      footRot.x,
      footRot.y,
      footRot.z,
    );
    const anklePos = vec3(footPos.x + ankleOff.x, footPos.y + ankleOff.y, footPos.z + ankleOff.z);

    const bridgeOff = rotateEulerXYZ(
      vec3(0, 0.048 * footScale, -0.124 * footScale),
      footRot.x,
      footRot.y,
      footRot.z,
    );
    const sockBridgePos = vec3(
      footPos.x + bridgeOff.x,
      footPos.y + bridgeOff.y,
      footPos.z + bridgeOff.z,
    );

    // Exact rigid-body pelvis FK for acetabulum / Hip Joint Center (constant 180 mm inter-HJC width)
    const hipPos = transformPelvisPoint(vec3(s * 0.09, 0, 0));

    // Exact 3D 2-bone leg IK preserving thigh/shin bone lengths across sprint bike whip
    // Open inside knee subtly toward the corner apex while tucking the outside knee
    const isInsideLeg = s * leanSide > 0;
    const cornerKneeShiftX =
      leanSide === 0
        ? 0
        : isInsideLeg
          ? leanSide * cornerIntensity * 0.28
          : leanSide * cornerIntensity * 0.06;
    const kneePoleDir = vec3(
      lerp(
        s * (0.04 + style.kneeTrackingXOffsetM * 4.5) -
          Math.sin(bikeRoll) * 0.45 +
          cornerKneeShiftX,
        s * 0.08,
        ob,
      ),
      lerp(0.18, 0.05, ob),
      1.0,
    );
    const kneePos = solveLegIK3D(
      hipPos,
      anklePos,
      thighLen,
      shinLen,
      kneePoleDir,
    );

    // Greater Trochanter landmark (~38 mm lateral femoral-neck offset rotating with femur)
    const fdx = kneePos.x - hipPos.x;
    const fdy = kneePos.y - hipPos.y;
    const fdz = kneePos.z - hipPos.z;
    const fLen = Math.hypot(fdx, fdy, fdz) || 1;
    const fx = fdx / fLen;
    const fy = fdy / fLen;
    const fz = fdz / fLen;
    const pelvLat = rotateEulerXYZ(vec3(s, 0, 0), torsoRot.x, torsoRot.y, torsoRot.z);
    const latDotF = pelvLat.x * fx + pelvLat.y * fy + pelvLat.z * fz;
    let nlx = pelvLat.x - fx * latDotF;
    let nly = pelvLat.y - fy * latDotF;
    let nlz = pelvLat.z - fz * latDotF;
    const nlLen = Math.hypot(nlx, nly, nlz) || 1;
    nlx /= nlLen;
    nly /= nlLen;
    nlz /= nlLen;
    const trochanterPos = vec3(
      hipPos.x + nlx * 0.038 + fx * 0.012,
      hipPos.y + nly * 0.038 + fy * 0.012,
      hipPos.z + nlz * 0.038 + fz * 0.012,
    );

    // EMG-aligned cycling activation: quad peak ~90° post-TDC, gastrocnemius ~110°–150°, hamstrings BDC/upstroke
    const quadMorph =
      Math.pow(Math.max(0, Math.sin(a - 0.08)), 1.2) * (0.58 + 0.55 * effort) * (1 - ob) + 0.2 * ob;
    const hamStretchMorph =
      Math.pow(Math.max(0, -Math.sin(a - 0.08)), 1.2) * (0.52 + 0.45 * effort) * (1 - ob);
    const calfContractMorph =
      Math.pow(Math.max(0, Math.sin(a - 0.42)), 1.15) * (0.58 + 0.55 * effort) * (1 - ob) +
      0.22 * ob;
    const calfStretchMorph =
      Math.pow(Math.max(0, -Math.sin(a - 0.42)), 1.15) * (0.48 + 0.42 * effort) * (1 - ob);

    return {
      side: s,
      hipPos,
      trochanterPos,
      kneePos,
      anklePos,
      footPos,
      footRot,
      sockBridgePos,
      pedalRotX,
      quadMorph,
      hamStretchMorph,
      calfContractMorph,
      calfStretchMorph,
    };
  };

  const legs: [RiderLegPose, RiderLegPose] = [buildLeg(-1), buildLeg(1)];

  // 7. Exact measured 3D joint angles on right side (side = -1), using acromion landmark for bike-fit
  const rLeg = legs[0];
  const rArm = arms[0];
  const shDy = rArm.acromionPos.y - rLeg.hipPos.y;
  const shDz = rArm.acromionPos.z - rLeg.hipPos.z;
  const torsoAngleDeg = Math.round((Math.atan2(Math.max(0, shDy), Math.max(1e-4, shDz)) * 180) / Math.PI * 10) / 10;
  const torsoYawDeg = Math.round(((torsoRot.y * 180) / Math.PI) * 10) / 10;
  const clavicleElevationDeg = rArm.clavicleElevationDeg;
  const scapulaUpwardRotDeg = rArm.scapulaUpwardRotDeg;
  const neckExtensionDeg = Math.round(angleBetweenDeg(rLeg.hipPos, neckBasePos, neckTopPos) * 10) / 10;
  const spineFlexDeg = Math.round(((lumbarRot.x + thoracicRot.x) * 180) / Math.PI * 10) / 10;
  const spineTwistDeg = Math.round(((lumbarRot.y + thoracicRot.y) * 180) / Math.PI * 10) / 10;
  const kneeExtensionDeg = Math.round(angleBetweenDeg(rLeg.hipPos, rLeg.kneePos, rLeg.anklePos) * 10) / 10;
  const hipAngleDeg = Math.round(angleBetweenDeg(rArm.acromionPos, rLeg.hipPos, rLeg.kneePos) * 10) / 10;
  const ankleAngleDeg = Math.round(angleBetweenDeg(rLeg.kneePos, rLeg.anklePos, rLeg.footPos) * 10) / 10;
  const elbowAngleDeg = Math.round(angleBetweenDeg(rArm.shoulderPos, rArm.elbowPos, rArm.wristPos) * 10) / 10;
  const wristAngleDeg = Math.round(angleBetweenDeg(rArm.elbowPos, rArm.wristPos, rArm.handPos) * 10) / 10;
  const footPitchDeg = Math.round((rLeg.footRot.x * 180) / Math.PI * 10) / 10;

  return {
    styleId: style.id,
    crankLengthM: style.crankLengthM,
    saddleCompY,
    climbStandFactor,
    sprintFactor,
    standFactor,
    descentTuckFactor,
    climbShiftFactor,
    offbikeFactor: ob,
    cornerDropFactor,
    cornerCoastFactor: blendState.cornerCoastFactor,
    effectiveCrankAngle,
    leanGroupRotZ: leanRad * (1 - ob),
    bikeSwayPosX: -0.24 * ob,
    bikeRollRad: bikeRoll,
    sternumPos,
    sacrumPos,
    ischialPos,
    thoracicDorsalDir,
    thoracicSuperiorDir,
    torsoPos,
    torsoRot,
    lumbarRot,
    thoracicRot,
    breathMorph,
    aeroTorsoMorph,
    uprightTorsoMorph,
    neckBasePos,
    neckTopPos,
    neckLengthM,
    headAnchorPos,
    headAnchorRot,
    neckPos,
    neckRotX,
    headGearWorldPos,
    headGearWorldRot,
    handGrip,
    gripWrapTightness,
    arms,
    legs,
    jointAngles: {
      kneeExtensionDeg,
      hipAngleDeg,
      ankleAngleDeg,
      footPitchDeg,
      torsoAngleDeg,
      torsoYawDeg,
      clavicleElevationDeg,
      scapulaUpwardRotDeg,
      neckExtensionDeg,
      spineFlexDeg,
      spineTwistDeg,
      elbowAngleDeg,
      wristAngleDeg,
    },
  };
}
