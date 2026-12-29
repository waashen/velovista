import type {
  RideSample,
  RideSummary,
  RiderPostureMode,
  RouteDefinition,
} from '../types/ride';
import { clamp } from '../utils/math';
import { exportRideToTcx as exportRideToTcxFromSummary } from './exporters/tcxExporter';

export const GRAVITY = 9.8067;
export const AIR_DENSITY = 1.225;
export const DEFAULT_CDA = 0.32;
export const DEFAULT_CRR = 0.004;
export const DRIVETRAIN_EFFICIENCY = 0.97;
const MIN_DRIVE_VELOCITY_MPS = 0.5;

/** ISO/ETRTO 700c road rim Bead Seat Diameter (mm). */
export const WHEEL_700C_BSD_MM = 622;
/** Standard modern road tire cross-section height (700×28c, mm). */
export const ROAD_TIRE_SECTION_MM = 28;
/** Outer rolling diameter of a 700×28c wheel (622 + 2×28 = 678 mm = 0.678 m). */
export const WHEEL_700C_OUTER_DIAMETER_M =
  (WHEEL_700C_BSD_MM + 2 * ROAD_TIRE_SECTION_MM) / 1000;
/** Outer rolling radius of a 700×28c wheel (0.339 m). */
export const WHEEL_700C_OUTER_RADIUS_M = WHEEL_700C_OUTER_DIAMETER_M / 2;
/** Outer rolling circumference of a 700×28c wheel (~2.130 m). */
export const WHEEL_700C_CIRCUMFERENCE_M = Math.PI * WHEEL_700C_OUTER_DIAMETER_M;

/** Returns instantaneous wheel angular velocity (rad/s) for a given ground speed (m/s). */
export function computeWheelAngularVelocityRadPerSec(
  speedMps: number,
  outerRadiusM: number = WHEEL_700C_OUTER_RADIUS_M,
): number {
  return Math.max(0, speedMps) / Math.max(0.05, outerRadiusM);
}

/** Returns instantaneous wheel rotational cadence (RPM) for a given ground speed (m/s). */
export function computeWheelCadenceRpm(
  speedMps: number,
  outerRadiusM: number = WHEEL_700C_OUTER_RADIUS_M,
): number {
  return (Math.max(0, speedMps) / (2 * Math.PI * Math.max(0.05, outerRadiusM))) * 60;
}

/**
 * Solves steady-state road velocity (m/s) matching the force model in `stepBikePhysics`
 * for both pedaling efforts and coasting descents (e.g. aero tuck).
 */
export function solveSteadyStateSpeedMps(input: BikePhysicsInput): number {
  const riderMass = input.riderWeightKg ?? 75;
  const bikeMass = input.bikeWeightKg ?? 9;
  const totalMass = riderMass + bikeMass;
  const grade = clamp(input.gradePct, -15, 25) / 100;
  const theta = Math.atan(grade);

  const rho = computeAirDensity(input.elevationM ?? 0);
  const postureKey = input.posture ?? 'cruise';
  const postureMult =
    input.postureCdaOverrides?.[postureKey] ?? computePostureCdaMultiplier(postureKey);
  const draftMult = input.draftingBonus ? 0.72 : 1;
  const effectiveCda = (input.cda ?? DEFAULT_CDA) * postureMult * draftMult;
  const crr = input.crr ?? DEFAULT_CRR;

  const fGravity = totalMass * GRAVITY * Math.sin(theta);
  const fRolling = totalMass * GRAVITY * Math.cos(theta) * crr;

  if (input.powerW < 5 && input.cadenceRpm < 10) {
    const netDownhill = -fGravity - fRolling;
    if (netDownhill <= 0) return 0;
    return clamp(Math.sqrt(netDownhill / Math.max(1e-6, 0.5 * rho * effectiveCda)), 0, 25);
  }

  const fDriveZero = (DRIVETRAIN_EFFICIENCY * Math.max(0, input.powerW)) / MIN_DRIVE_VELOCITY_MPS;
  if (fDriveZero <= fGravity + fRolling) return 0;

  let lo = 0;
  let hi = 25;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) * 0.5;
    const fDrive =
      (DRIVETRAIN_EFFICIENCY * Math.max(0, input.powerW)) / Math.max(mid, MIN_DRIVE_VELOCITY_MPS);
    const fResist = fGravity + fRolling + 0.5 * rho * effectiveCda * mid * mid;
    if (fDrive > fResist) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) * 0.5;
}

export function computeAirDensity(elevationM: number = 0): number {
  return AIR_DENSITY * Math.exp(-Math.max(0, elevationM) / 8500);
}

export function computePostureCdaMultiplier(posture: RiderPostureMode = 'cruise'): number {
  switch (posture) {
    case 'tuck':
      return 0.78;
    case 'climb':
      return 1.08;
    case 'climb-stand':
      return 1.22;
    case 'sprint':
      return 1.06;
    case 'cruise':
    default:
      return 1.0;
  }
}

export function inferRiderPosture(params: {
  powerW: number;
  cadenceRpm: number;
  gradePct: number;
  speedKmh: number;
  ftpWatts?: number;
}): RiderPostureMode {
  const ftp = params.ftpWatts ?? 220;
  if (params.powerW < 40 && params.gradePct <= -3 && params.speedKmh >= 42) {
    return 'tuck';
  }
  if (params.gradePct >= 7.5 && params.cadenceRpm >= 42 && params.powerW >= ftp * 1.15) {
    return 'climb-stand';
  }
  if (params.powerW >= ftp * 1.45 && params.cadenceRpm >= 70 && params.gradePct < 7.5) {
    return 'sprint';
  }
  if (params.gradePct >= 6 && params.cadenceRpm > 0 && params.cadenceRpm < 76) {
    return 'climb';
  }
  return 'cruise';
}

export interface BikePhysicsState {
  speedMps: number;
}

export interface BikePhysicsInput {
  powerW: number;
  cadenceRpm: number;
  gradePct: number;
  riderWeightKg?: number;
  bikeWeightKg?: number;
  draftingBonus?: boolean;
  cda?: number;
  crr?: number;
  elevationM?: number;
  posture?: RiderPostureMode;
  postureCdaOverrides?: Partial<Record<RiderPostureMode, number>>;
}

export interface BikePhysicsOutput {
  speedMps: number;
  speedKmh: number;
}

/**
 * Advances bike velocity using longitudinal cycling forces:
 * gravity, rolling resistance, aerodynamic drag, and drivetrain power.
 * Coasts down cleanly on flat/uphill, and accelerates naturally on steep descents.
 */
export function stepBikePhysics(
  state: BikePhysicsState,
  input: BikePhysicsInput,
  dtSec: number,
): BikePhysicsOutput {
  const dt = clamp(dtSec, 0.001, 0.5);
  const riderMass = input.riderWeightKg ?? 75;
  const bikeMass = input.bikeWeightKg ?? 9;
  const totalMass = riderMass + bikeMass;
  const grade = clamp(input.gradePct, -15, 25) / 100;
  const theta = Math.atan(grade);

  const v = Math.max(0, state.speedMps);
  const rho = computeAirDensity(input.elevationM ?? 0);
  const postureKey = input.posture ?? 'cruise';
  const postureMult =
    input.postureCdaOverrides?.[postureKey] ?? computePostureCdaMultiplier(postureKey);
  const draftMult = input.draftingBonus ? 0.72 : 1;
  const effectiveCda = (input.cda ?? DEFAULT_CDA) * postureMult * draftMult;
  const crr = input.crr ?? DEFAULT_CRR;

  const fGravity = totalMass * GRAVITY * Math.sin(theta);
  const fRolling = totalMass * GRAVITY * Math.cos(theta) * crr;
  const fAero = 0.5 * rho * effectiveCda * v * v;

  // Coasting (zero pedaling input): integrate gravity/aero/rolling on descents;
  // apply realistic coast-down braking when net force is decelerating.
  if (input.powerW < 5 && input.cadenceRpm < 10) {
    const fCoast = -fGravity - fRolling - fAero;
    const accel = fCoast > 0 ? fCoast / totalMass : Math.min(fCoast / totalMass, -1.8);
    const nextV = clamp(v + accel * dt, 0, 25);
    return {
      speedMps: nextV,
      speedKmh: nextV * 3.6,
    };
  }

  const fDrive =
    (DRIVETRAIN_EFFICIENCY * Math.max(0, input.powerW)) / Math.max(v, MIN_DRIVE_VELOCITY_MPS);
  const fNet = fDrive - fGravity - fRolling - fAero;
  const accel = fNet / totalMass;

  const nextV = clamp(v + accel * dt, 0, 25); // max ~90 km/h
  return {
    speedMps: nextV,
    speedKmh: nextV * 3.6,
  };
}

/**
 * Solves steady-state road speed (km/h) at baseWatts for the current slope
 * so video playback feels natural on climbs and descents.
 */
export function computeReferenceSpeedKmh(
  gradePct: number,
  baseWatts: number = 190,
  riderWeightKg: number = 75,
  bikeWeightKg: number = 9,
): number {
  const mass = riderWeightKg + bikeWeightKg;
  const theta = Math.atan(clamp(gradePct, -15, 25) / 100);
  const fGravity = mass * GRAVITY * Math.sin(theta);
  const fRolling = mass * GRAVITY * Math.cos(theta) * DEFAULT_CRR;

  // Binary search steady-state velocity in [0.5, 25] m/s
  let lo = 0.5;
  let hi = 25;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) * 0.5;
    const fDrive = (DRIVETRAIN_EFFICIENCY * Math.max(50, baseWatts)) / mid;
    const fResist = fGravity + fRolling + 0.5 * AIR_DENSITY * DEFAULT_CDA * mid * mid;
    if (fDrive > fResist) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const steadyKmh = ((lo + hi) * 0.5) * 3.6;
  return Math.round(clamp(steadyKmh, 10, 55) * 10) / 10;
}

// Phase 1 backward-compatible re-exports
export { sampleRouteAtDistance, parseGpxToRoute } from './routeEngine';
export { haversineMeters } from '../utils/geo';
export {
  computeTargetPlaybackRate,
  quantizeYouTubeRate,
  extractYouTubeVideoId,
} from './videoSync';
export { resolveSampleGps } from './exporters/sampleNormalizer';
export { getPowerZone } from './powerZones';

export function exportRideToTcx(
  samples: RideSample[],
  summary: RideSummary,
  fallbackRoute?: RouteDefinition,
): string {
  return exportRideToTcxFromSummary({ ...summary, samples }, fallbackRoute);
}
