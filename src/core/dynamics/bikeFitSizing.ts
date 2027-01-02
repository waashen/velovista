import type {
  BikeFrameSize,
  HandGripTarget,
  RiderBodyMeasurements,
  RiderGender,
  RiderStyleProfile,
} from '../../types/ride';
import { clamp } from '../../utils/math';

export const DEFAULT_BODY_MEASUREMENTS: RiderBodyMeasurements = {
  heightCm: 180,
  inseamCm: 84.5,
  armLengthCm: 59.5,
  frameSize: 'auto',
};

export const DEFAULT_FEMALE_BODY_MEASUREMENTS: RiderBodyMeasurements = {
  heightCm: 165,
  inseamCm: 77.0,
  armLengthCm: 53.5,
  frameSize: 'auto',
};

export function getDefaultBodyMeasurements(gender: RiderGender = 'male'): RiderBodyMeasurements {
  return gender === 'female'
    ? { ...DEFAULT_FEMALE_BODY_MEASUREMENTS }
    : { ...DEFAULT_BODY_MEASUREMENTS };
}

export const BIKE_FRAME_SIZES: readonly BikeFrameSize[] = ['XS', 'S', 'M', 'L', 'XL'] as const;

export interface FrameSizeGeometrySpec {
  size: BikeFrameSize;
  heightMinCm: number;
  heightMaxCm: number;
  inseamMinCm: number;
  inseamMaxCm: number;
  stackMm: number;
  reachMm: number;
  seatTubeAngleDeg: number;
  headTubeAngleDeg: number;
  headTubeMm: number;
  bbDropMm: number;
  chainstayMm: number;
  stemMm: number;
  barWidthMm: number;
  barReachMm: number;
  barDropMm: number;
  crankMm: number;
  crossRef: string;
}

/**
 * Unified road-race frame geometry chart calibrated to standard modern
 * compact aero/all-round race frames (XS–XL Stack/Reach/STA/HTA/HT/BB Drop/CS).
 */
export const BIKE_FRAME_SIZE_CHART: Readonly<Record<BikeFrameSize, FrameSizeGeometrySpec>> = {
  XS: {
    size: 'XS',
    heightMinCm: 158,
    heightMaxCm: 168,
    inseamMinCm: 73,
    inseamMaxCm: 78,
    stackMm: 495,
    reachMm: 368,
    seatTubeAngleDeg: 75.0,
    headTubeAngleDeg: 70.8,
    headTubeMm: 88.5,
    bbDropMm: 74,
    chainstayMm: 408,
    stemMm: 90,
    barWidthMm: 360,
    barReachMm: 75,
    barDropMm: 125,
    crankMm: 165,
    crossRef: '48–50 cm Class · Compact Race',
  },
  S: {
    size: 'S',
    heightMinCm: 168,
    heightMaxCm: 176,
    inseamMinCm: 78,
    inseamMaxCm: 82.5,
    stackMm: 520,
    reachMm: 377,
    seatTubeAngleDeg: 74.5,
    headTubeAngleDeg: 71.9,
    headTubeMm: 108.5,
    bbDropMm: 74,
    chainstayMm: 408,
    stemMm: 100,
    barWidthMm: 370,
    barReachMm: 77,
    barDropMm: 128,
    crankMm: 165,
    crossRef: '51–52 cm Class · Race Fit',
  },
  M: {
    size: 'M',
    heightMinCm: 176,
    heightMaxCm: 183,
    inseamMinCm: 82.5,
    inseamMaxCm: 87,
    stackMm: 552,
    reachMm: 392,
    seatTubeAngleDeg: 74.0,
    headTubeAngleDeg: 73.0,
    headTubeMm: 128.5,
    bbDropMm: 72,
    chainstayMm: 408,
    stemMm: 115,
    barWidthMm: 386,
    barReachMm: 79,
    barDropMm: 130,
    crankMm: 170,
    crossRef: '54 cm Class · Standard Race',
  },
  L: {
    size: 'L',
    heightMinCm: 183,
    heightMaxCm: 190,
    inseamMinCm: 87,
    inseamMaxCm: 91.5,
    stackMm: 565,
    reachMm: 395,
    seatTubeAngleDeg: 73.7,
    headTubeAngleDeg: 73.5,
    headTubeMm: 150.5,
    bbDropMm: 72,
    chainstayMm: 408,
    stemMm: 120,
    barWidthMm: 390,
    barReachMm: 80,
    barDropMm: 132,
    crankMm: 172.5,
    crossRef: '56 cm Class · Tall Race',
  },
  XL: {
    size: 'XL',
    heightMinCm: 190,
    heightMaxCm: 200,
    inseamMinCm: 91.5,
    inseamMaxCm: 97,
    stackMm: 590,
    reachMm: 404,
    seatTubeAngleDeg: 73.0,
    headTubeAngleDeg: 73.5,
    headTubeMm: 176.5,
    bbDropMm: 72,
    chainstayMm: 408,
    stemMm: 130,
    barWidthMm: 400,
    barReachMm: 82,
    barDropMm: 135,
    crankMm: 175,
    crossRef: '58–60 cm Class · Extended Race',
  },
};

export type ProportionProfile = 'leggy' | 'balanced' | 'long-torso';

export interface GripContactSpec {
  xAbs: number;
  y: number;
  z: number;
  rotX: number;
  rotYSign: number;
  rotZSign: number;
  wrapTightness: number;
}

/** Size M baseline hand contacts matching dualYAeroFrame.ts and standardFrames.ts (180 cm metric). */
export const BASE_GRIP_CONTACTS: Readonly<Record<HandGripTarget, GripContactSpec>> = {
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

export interface ResolvedBikeFit {
  measurements: Required<RiderBodyMeasurements>;
  recommendedSize: BikeFrameSize;
  activeSize: BikeFrameSize;
  spec: FrameSizeGeometrySpec;
  inseamRatio: number;
  armRatio: number;
  proportionProfile: ProportionProfile;
  stackToReachRatio: number;
  spacerAdjMm: number;
  stemMm: number;
  barWidthMm: number;
  lemondSaddleHeightMm: number;
  saddleToBarDropMm: number;
  /** Physical deltas relative to Size M baseline (178 / 83.5 / 59) — strictly 0 at default. */
  deltaStackM: number;
  deltaReachM: number;
  deltaStemM: number;
  deltaBbDropM: number;
  bbY: number;
  barHalfWidthM: number;
  barReachM: number;
  barDropM: number;
  saddleDeltaY: number;
  saddleDeltaZ: number;
  /** Biomechanical limb & torso scales (1.0 at default 178 / 83.5 / 59). */
  legScale: number;
  armScale: number;
  torsoScale: number;
  thighLengthM: number;
  shinLengthM: number;
  upperArmLenM: number;
  forearmLenM: number;
  gripContacts: Record<HandGripTarget, GripContactSpec>;
}

/**
 * Recommends a road frame size (`XS`–`XL`) using combined height + inseam
 * scoring with proportion tie-breaking:
 * - Leggy riders (`inseam / height > 0.482`) bias down for shorter reach.
 * - Long-torso riders (`inseam / height < 0.454`) bias up for extra cockpit length.
 */
function recommendFrameSize(
  heightCm: number,
  inseamCm: number,
  armLengthCm: number,
): { size: BikeFrameSize; profile: ProportionProfile; inseamRatio: number; armRatio: number } {
  const inseamRatio = inseamCm / heightCm;
  const armRatio = armLengthCm / heightCm;
  const profile: ProportionProfile =
    inseamRatio > 0.482 ? 'leggy' : inseamRatio < 0.454 ? 'long-torso' : 'balanced';

  // Continuous normalized score mapped cleanly to [0=XS, 1=S, 2=M, 3=L, 4=XL]
  // Midpoints: XS=163/75.5, S=172/80.25, M=179.5/84.75, L=186.5/89.25, XL=195/94.25
  const hScore =
    heightCm <= 168
      ? (heightCm - 163) / 9
      : heightCm <= 176
        ? 0.5 + (heightCm - 168) / 8
        : heightCm <= 183
          ? 1.5 + (heightCm - 176) / 7
          : heightCm <= 190
            ? 2.5 + (heightCm - 183) / 7
            : 3.5 + (heightCm - 190) / 10;

  const iScore =
    inseamCm <= 78
      ? (inseamCm - 73) / 5 - 0.5
      : inseamCm <= 82.5
        ? 0.5 + (inseamCm - 78) / 4.5
        : inseamCm <= 87
          ? 1.5 + (inseamCm - 82.5) / 4.5
          : inseamCm <= 91.5
            ? 2.5 + (inseamCm - 87) / 4.5
            : 3.5 + (inseamCm - 91.5) / 5.5;

  let combined = hScore * 0.56 + iScore * 0.44;
  // Proportion tie-breaking near size borders
  if (profile === 'leggy') combined -= 0.18;
  else if (profile === 'long-torso') combined += 0.18;
  if (armRatio < 0.318) combined -= 0.1;
  else if (armRatio > 0.345) combined += 0.1;

  const idx = clamp(Math.round(combined), 0, BIKE_FRAME_SIZES.length - 1);
  return {
    size: BIKE_FRAME_SIZES[idx],
    profile,
    inseamRatio: Math.round(inseamRatio * 1000) / 1000,
    armRatio: Math.round(armRatio * 1000) / 1000,
  };
}

/**
 * Resolves full anthropometric bike sizing, frame geometry deltas, LeMond saddle height,
 * limb scales, and cockpit grip coordinates relative to Size M baseline (`178 / 83.5 / 59`).
 */
export function resolveBikeFit(
  body?: Partial<RiderBodyMeasurements>,
  style?: RiderStyleProfile,
  gender: RiderGender = 'male',
): ResolvedBikeFit {
  const defaults = getDefaultBodyMeasurements(gender);
  const heightCm = clamp(body?.heightCm ?? defaults.heightCm, 152, 202);
  const inseamCm = clamp(body?.inseamCm ?? defaults.inseamCm, 68, 98);
  const armLengthCm = clamp(body?.armLengthCm ?? defaults.armLengthCm, 44, 72);
  const requestedSize = body?.frameSize ?? 'auto';

  const { size: recommendedSize, profile, inseamRatio, armRatio } = recommendFrameSize(
    heightCm,
    inseamCm,
    armLengthCm,
  );
  const activeSize: BikeFrameSize = requestedSize === 'auto' ? recommendedSize : requestedSize;
  const spec = BIKE_FRAME_SIZE_CHART[activeSize];

  const isDefault =
    Math.abs(heightCm - DEFAULT_BODY_MEASUREMENTS.heightCm) < 1e-4 &&
    Math.abs(inseamCm - DEFAULT_BODY_MEASUREMENTS.inseamCm) < 1e-4 &&
    Math.abs(armLengthCm - DEFAULT_BODY_MEASUREMENTS.armLengthCm) < 1e-4 &&
    activeSize === 'M';

  // Spacer adjustment: short-arm or leggy riders get up to +10 mm comfort stack; long-arm stays slammed
  const rawSpacerMm =
    profile === 'leggy' ? 6 : armRatio < 0.32 ? Math.min(10, (0.3315 - armRatio) * 350) : 0;
  const spacerAdjMm = isDefault ? 0 : Math.round(clamp(rawSpacerMm, 0, 12));

  // Stem length tuned by arm length vs expected arm length for height
  const expectedArmCm = heightCm * 0.33056; // 59.5 / 180.0
  const rawStemM = isDefault
    ? spec.stemMm / 1000
    : clamp(spec.stemMm / 1000 + (armLengthCm - expectedArmCm) * 0.004, 0.08, 0.14);
  const stemMm = Math.round(rawStemM * 1000);
  const deltaStemM = rawStemM - 0.115;

  const deltaStackM = (spec.stackMm - 552) / 1000 + spacerAdjMm / 1000;
  const deltaReachM = (spec.reachMm - 392) / 1000;
  const deltaBbDropM = (spec.bbDropMm - 72) / 1000;
  const bbY = 0.268 - deltaBbDropM;

  const rawBarHalfWidthM = (spec.barWidthMm / 1000) * 0.5;
  const barHalfWidthM =
    gender === 'female' ? Math.max(0.18, rawBarHalfWidthM * 0.935) : rawBarHalfWidthM;
  const barReachM = spec.barReachMm / 1000;
  const barDropM = spec.barDropMm / 1000;
  const deltaBarReachM = barReachM - 0.079;
  const deltaBarDropM = barDropM - 0.13;

  // Biomechanical limb & torso scales (strictly 1.0 at default 180 / 84.5 / 59.5)
  const legScale = isDefault ? 1 : clamp(inseamCm / 84.5, 0.78, 1.2);
  const armScale = isDefault ? 1 : clamp(armLengthCm / 59.5, 0.78, 1.2);
  const torsoScale = isDefault ? 1 : clamp((heightCm - inseamCm) / (180 - 84.5), 0.82, 1.18);

  // LeMond saddle height = 0.883 * inseam (projected along frame seat tube angle)
  // plus proportional foot/ankle BDC stack compensation matching scaled ankleOff
  const lemondSaddleHeightMm = Math.round(inseamCm * 10 * 0.883);
  const deltaSaddleAlongTubeM = isDefault
    ? 0
    : clamp((inseamCm - 84.5) * 0.00883, -0.14, 0.15);
  const staRad = (spec.seatTubeAngleDeg * Math.PI) / 180;
  const footStackDeltaY = isDefault ? 0 : (legScale - 1) * 0.068;
  const saddleDeltaY = deltaSaddleAlongTubeM * Math.sin(staRad) - deltaBbDropM + footStackDeltaY;
  const saddleDeltaZ = -deltaSaddleAlongTubeM * Math.cos(staRad);

  const thighLengthM = (style?.thighLengthM ?? 0.441) * legScale;
  const shinLengthM = (style?.shinLengthM ?? 0.432) * legScale;
  // Skeletal joint-center segment lengths (GH -> EJC, EJC -> WJC; de Leva 1996),
  // distinct from surface Acromion-to-Wrist armLengthCm (~4.7 cm above GH):
  // 180 cm Male (armScale = 1.0): 29.1 + 25.7 = 54.8 cm; 165 cm Female (53.5 / 59.5): 26.2 + 23.1 = 49.3 cm.
  const upperArmLenM = 0.291 * armScale;
  const forearmLenM = 0.257 * armScale;

  // Synchronized 3D handlebar/hood/drop grip coordinates matching parameterized frame geometry
  const barWidthDelta = barHalfWidthM - 0.193;
  const zBarTopShift = deltaReachM + deltaStemM;
  const gripContacts: Record<HandGripTarget, GripContactSpec> = {
    tops: {
      ...BASE_GRIP_CONTACTS.tops,
      xAbs: Math.max(0.115, BASE_GRIP_CONTACTS.tops.xAbs + barWidthDelta * 0.65),
      y: BASE_GRIP_CONTACTS.tops.y + deltaStackM - deltaBbDropM,
      z: BASE_GRIP_CONTACTS.tops.z + zBarTopShift,
    },
    hoods: {
      ...BASE_GRIP_CONTACTS.hoods,
      xAbs: barHalfWidthM,
      y: BASE_GRIP_CONTACTS.hoods.y + deltaStackM - deltaBbDropM,
      z: BASE_GRIP_CONTACTS.hoods.z + zBarTopShift + deltaBarReachM,
    },
    'aero-hoods': {
      ...BASE_GRIP_CONTACTS['aero-hoods'],
      xAbs: barHalfWidthM - 0.005,
      y: BASE_GRIP_CONTACTS['aero-hoods'].y + deltaStackM - deltaBbDropM,
      z: BASE_GRIP_CONTACTS['aero-hoods'].z + zBarTopShift + deltaBarReachM,
    },
    drops: {
      ...BASE_GRIP_CONTACTS.drops,
      xAbs: barHalfWidthM + 0.011,
      y: BASE_GRIP_CONTACTS.drops.y + deltaStackM - deltaBbDropM - deltaBarDropM,
      z: BASE_GRIP_CONTACTS.drops.z + zBarTopShift + deltaBarReachM,
    },
  };

  // Saddle-to-bar drop (mm) based on actual Y coordinates (saddle top ~0.970 + saddleDeltaY vs bar top ~0.872)
  const saddleTopY = 0.97 + saddleDeltaY;
  const barTopY = 0.872 + deltaStackM - deltaBbDropM;
  const saddleToBarDropMm = Math.round((saddleTopY - barTopY) * 1000);

  return {
    measurements: {
      heightCm: Math.round(heightCm * 10) / 10,
      inseamCm: Math.round(inseamCm * 10) / 10,
      armLengthCm: Math.round(armLengthCm * 10) / 10,
      frameSize: requestedSize,
    },
    recommendedSize,
    activeSize,
    spec,
    inseamRatio,
    armRatio,
    proportionProfile: profile,
    stackToReachRatio: Math.round((spec.stackMm / spec.reachMm) * 100) / 100,
    spacerAdjMm,
    stemMm,
    barWidthMm: spec.barWidthMm,
    lemondSaddleHeightMm,
    saddleToBarDropMm,
    deltaStackM,
    deltaReachM,
    deltaStemM,
    deltaBbDropM,
    bbY,
    barHalfWidthM,
    barReachM,
    barDropM,
    saddleDeltaY,
    saddleDeltaZ,
    legScale,
    armScale,
    torsoScale,
    thighLengthM,
    shinLengthM,
    upperArmLenM,
    forearmLenM,
    gripContacts,
  };
}
