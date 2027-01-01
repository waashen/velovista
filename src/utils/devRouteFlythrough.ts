import type { RouteDefinition } from '../types/ride';

export const FLYTHROUGH_SPEED_MULTIPLIERS = [1, 5, 15, 30] as const;
export type FlythroughSpeedMultiplier = (typeof FLYTHROUGH_SPEED_MULTIPLIERS)[number];

export const FLYTHROUGH_NUDGE_M = 100;
export const FLYTHROUGH_SHIFT_NUDGE_M = 500;

export function isLocalhostDevFlythroughAllowed(
  isDev: boolean = Boolean(import.meta.env.DEV),
  hostname?: string,
): boolean {
  if (!isDev) return false;
  const host = (
    hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '')
  ).toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

export function clampFlythroughDistanceM(route: RouteDefinition, targetM: number): number {
  if (!Number.isFinite(targetM)) return 0;
  return Math.max(0, Math.min(Math.max(0, route.distanceM), targetM));
}

export function computeFlythroughNudgeMeters(shiftKey: boolean): number {
  return shiftKey ? FLYTHROUGH_SHIFT_NUDGE_M : FLYTHROUGH_NUDGE_M;
}
