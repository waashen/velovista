import type { RideSample, RideSummary, RouteDefinition } from '../../types/ride';
import { sampleRouteAtDistance } from '../routeEngine';

export interface NormalizedRideSample extends RideSample {
  lat: number;
  lon: number;
}

export interface NormalizedRideExportInput {
  startMs: number;
  samples: NormalizedRideSample[];
  caloriesKcal: number;
}

function fallbackLoopGps(distanceM: number): { lat: number; lon: number } {
  // Smooth closed fallback loop near Swiss Alps for legacy rides without stored GPS
  const anchorLat = 46.5615;
  const anchorLon = 8.3375;
  const loopLen = 12000;
  const ang = ((distanceM % loopLen) / loopLen) * Math.PI * 2;
  const radiusM = loopLen / (2 * Math.PI);
  const eastM = Math.sin(ang) * radiusM;
  const northM = (1 - Math.cos(ang)) * radiusM;
  return {
    lat: anchorLat + northM / 111320,
    lon: anchorLon + eastM / (111320 * Math.cos((anchorLat * Math.PI) / 180)),
  };
}

/**
 * Resolves GPS coordinates for a ride sample (stored lat/lon -> route lookup -> fallback loop).
 * Shared by both TCX and FIT exporters.
 */
export function resolveSampleGps(
  sample: RideSample,
  fallbackRoute?: RouteDefinition,
): { lat: number; lon: number } {
  if (sample.lat !== undefined && sample.lon !== undefined) {
    return { lat: sample.lat, lon: sample.lon };
  }
  const sampled = fallbackRoute ? sampleRouteAtDistance(fallbackRoute, sample.distanceM) : null;
  if (sampled?.lat !== undefined && sampled?.lon !== undefined) {
    return { lat: sampled.lat, lon: sampled.lon };
  }
  return fallbackLoopGps(sample.distanceM);
}

/**
 * Normalizes a RideSummary into a guaranteed non-empty list of samples with resolved GPS
 * coordinates and derived calories for activity exporters.
 */
export function normalizeRideExportInput(
  summary: RideSummary,
  route?: RouteDefinition,
): NormalizedRideExportInput {
  const startMs = new Date(summary.startedAtIso).getTime();
  const rawSamples: RideSample[] =
    summary.samples.length > 0
      ? summary.samples
      : [
          {
            timestampMs: startMs,
            elapsedSec: 0,
            distanceM: 0,
            elevationM: 0,
            speedKmh: 0,
            powerW: summary.avgPowerW,
            cadenceRpm: summary.avgCadenceRpm,
            heartRateBpm: summary.avgHeartRateBpm,
          },
        ];

  const samples: NormalizedRideSample[] = rawSamples.map((s) => {
    const { lat, lon } = resolveSampleGps(s, route);
    return {
      ...s,
      lat,
      lon,
    };
  });

  return {
    startMs,
    samples,
    caloriesKcal: Math.round(summary.kilojoules * 0.96),
  };
}
