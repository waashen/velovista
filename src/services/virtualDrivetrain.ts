import { clamp } from '../utils/math';

export const MIN_VIRTUAL_GEAR = 1;
export const MAX_VIRTUAL_GEAR = 24;
export const NEUTRAL_VIRTUAL_GEAR = 12;

/**
 * Computes effective trainer resistance grade combining real route slope
 * scaled by trainer difficulty (with 50% downhill scaling) and 24-speed virtual gear offset.
 * Gear 12 = neutral (0% offset); each step shifts ~0.65% grade.
 */
export function computeEffectiveTrainerGrade(
  routeGradePct: number,
  virtualGear: number,
  trainerDifficultyPct: number,
): number {
  const clampedGear = clamp(Math.round(virtualGear), MIN_VIRTUAL_GEAR, MAX_VIRTUAL_GEAR);
  const gearGradeOffset = (clampedGear - NEUTRAL_VIRTUAL_GEAR) * 0.65;
  const slopeScale = routeGradePct < 0 ? 0.5 : 1;
  const scaledRoute = routeGradePct * slopeScale * (clamp(trainerDifficultyPct, 0, 100) / 100);
  return Math.round(clamp(scaledRoute + gearGradeOffset, -10, 20) * 100) / 100;
}

/**
 * Exponentially smooths noisy GPX route grades before dispatching to smart trainers.
 */
export function smoothGradePct(
  prevGradePct: number,
  targetGradePct: number,
  dtSec: number,
  tauSec: number = 1.2,
): number {
  const alpha = 1 - Math.exp(-Math.max(0, dtSec) / Math.max(0.05, tauSec));
  return prevGradePct + (targetGradePct - prevGradePct) * alpha;
}
