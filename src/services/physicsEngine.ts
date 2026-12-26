import type { RideSample, RideSummary, RouteDefinition } from '../types/ride';
import { clamp } from '../utils/math';
import { exportRideToTcx as exportRideToTcxFromSummary } from './exporters/tcxExporter';

export const GRAVITY = 9.8067;
export const AIR_DENSITY = 1.225;
export const DEFAULT_CDA = 0.32;
export const DEFAULT_CRR = 0.004;
export const DRIVETRAIN_EFFICIENCY = 0.97;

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
}

export interface BikePhysicsOutput {
  speedMps: number;
  speedKmh: number;
}

/**
 * Advances bike velocity using longitudinal cycling forces:
 * gravity, rolling resistance, aerodynamic drag, and drivetrain power.
 * Smoothly coasts down to 0 when pedals stop.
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

  // Coast-down deceleration when stopped pedaling
  if (input.powerW < 5 && input.cadenceRpm < 10) {
    const coasted = Math.max(0, v - 1.8 * dt);
    return {
      speedMps: coasted,
      speedKmh: coasted * 3.6,
    };
  }

  const cda = input.draftingBonus ? DEFAULT_CDA * 0.72 : DEFAULT_CDA;
  const fGravity = totalMass * GRAVITY * Math.sin(theta);
  const fRolling = totalMass * GRAVITY * Math.cos(theta) * DEFAULT_CRR;
  const fAero = 0.5 * AIR_DENSITY * cda * v * v;
  const fDrive = (DRIVETRAIN_EFFICIENCY * Math.max(0, input.powerW)) / Math.max(v, 1.5);

  const fNet = fDrive - fGravity - fRolling - fAero;
  const accel = fNet / totalMass;

  const nextV = clamp(v + accel * dt, 0, 22.5); // max ~81 km/h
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
