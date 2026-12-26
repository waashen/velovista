import type { RouteDefinition, RoutePoint } from '../types/ride';
import { haversineMeters } from '../utils/geo';
import { clamp } from '../utils/math';

export interface ResolvedRouteDistance {
  effectiveDistanceM: number;
  progress: number;
  lapNumber: number;
  reversing: boolean;
  isClosedLoop: boolean;
}

function hasFiniteCoord(val: number | undefined): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

/**
 * Returns true if the route forms a closed GPS loop (endpoints within 150m),
 * or if GPS coordinates are absent/non-finite on either endpoint.
 */
export function isClosedRouteLoop(route: RouteDefinition): boolean {
  const points = route.points;
  if (points.length === 0) return true;
  const first = points[0];
  const last = points[points.length - 1];
  if (
    hasFiniteCoord(first.lat) &&
    hasFiniteCoord(first.lon) &&
    hasFiniteCoord(last.lat) &&
    hasFiniteCoord(last.lon)
  ) {
    return haversineMeters(first.lat, first.lon, last.lat, last.lon) <= 150;
  }
  return true;
}

/**
 * Resolves cumulative ride distance along a route, applying closed-loop modulo
 * wrapping or smooth out-and-back reversal on odd laps for open point-to-point routes.
 */
export function resolveRouteDistance(
  route: RouteDefinition,
  distanceM: number,
): ResolvedRouteDistance {
  const isClosedLoop = isClosedRouteLoop(route);
  const totalDist = route.distanceM;
  if (totalDist <= 0) {
    return {
      effectiveDistanceM: 0,
      progress: 0,
      lapNumber: 1,
      reversing: false,
      isClosedLoop,
    };
  }

  const lapNumber = Math.floor(Math.max(0, distanceM) / totalDist) + 1;
  let effectiveDistanceM = 0;
  let reversing = false;

  if (!isClosedLoop && distanceM >= 0) {
    const lap = Math.floor(distanceM / totalDist);
    const rem = distanceM % totalDist;
    reversing = lap % 2 === 1;
    effectiveDistanceM = reversing ? totalDist - rem : rem;
  } else {
    effectiveDistanceM = ((distanceM % totalDist) + totalDist) % totalDist;
  }

  return {
    effectiveDistanceM,
    progress: effectiveDistanceM / totalDist,
    lapNumber,
    reversing,
    isClosedLoop,
  };
}

/**
 * Interpolates route elevation, slope grade, and GPS coordinates at any distanceM.
 * Uses smooth out-and-back turnaround on open point-to-point GPX routes so multi-lap
 * rides never teleport across the map.
 */
export function sampleRouteAtDistance(
  route: RouteDefinition,
  distanceM: number,
): {
  elevationM: number;
  gradePct: number;
  progress: number;
  lat?: number;
  lon?: number;
  reversing: boolean;
  lapNumber: number;
} {
  const points = route.points;
  if (points.length === 0) {
    return { elevationM: 0, gradePct: 0, progress: 0, reversing: false, lapNumber: 1 };
  }

  const { effectiveDistanceM, progress, lapNumber, reversing } = resolveRouteDistance(
    route,
    distanceM,
  );

  if (effectiveDistanceM <= points[0].distanceM) {
    return {
      elevationM: points[0].elevationM,
      gradePct: reversing ? -points[0].gradePct : points[0].gradePct,
      progress,
      lat: points[0].lat,
      lon: points[0].lon,
      reversing,
      lapNumber,
    };
  }

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    if (effectiveDistanceM <= curr.distanceM) {
      const span = Math.max(1, curr.distanceM - prev.distanceM);
      const t = (effectiveDistanceM - prev.distanceM) / span;
      const grade = prev.gradePct + (curr.gradePct - prev.gradePct) * t;
      const hasGps =
        prev.lat !== undefined &&
        prev.lon !== undefined &&
        curr.lat !== undefined &&
        curr.lon !== undefined;
      return {
        elevationM: prev.elevationM + (curr.elevationM - prev.elevationM) * t,
        gradePct: reversing ? -grade : grade,
        progress,
        lat: hasGps ? prev.lat! + (curr.lat! - prev.lat!) * t : undefined,
        lon: hasGps ? prev.lon! + (curr.lon! - prev.lon!) * t : undefined,
        reversing,
        lapNumber,
      };
    }
  }

  const last = points[points.length - 1];
  return {
    elevationM: last.elevationM,
    gradePct: reversing ? -last.gradePct : last.gradePct,
    progress,
    lat: last.lat,
    lon: last.lon,
    reversing,
    lapNumber,
  };
}

/**
 * Parses a GPX XML string into a RouteDefinition with Haversine distance
 * and 5-point moving-average elevation smoothing.
 */
export function parseGpxToRoute(xmlText: string, fileName: string): RouteDefinition {
  const ptRegex = /<(?:trkpt|rtept)\b([^>]*)>([\s\S]*?)<\/(?:trkpt|rtept)>/gi;
  const raw: Array<{ lat: number; lon: number; ele: number }> = [];
  let match: RegExpExecArray | null;

  while ((match = ptRegex.exec(xmlText)) !== null) {
    const attrs = match[1];
    const body = match[2];
    const latMatch = /lat=["']([^"']+)["']/i.exec(attrs);
    const lonMatch = /lon=["']([^"']+)["']/i.exec(attrs);
    if (!latMatch || !lonMatch) continue;
    const lat = Number(latMatch[1]);
    const lon = Number(lonMatch[1]);
    const eleMatch = /<ele>\s*([^<]+?)\s*<\/ele>/i.exec(body);
    const ele = eleMatch ? Number(eleMatch[1]) : 0;
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      raw.push({ lat, lon, ele: Number.isFinite(ele) ? ele : 0 });
    }
  }

  if (raw.length < 2) {
    throw new Error('GPX file must contain at least 2 track or route points.');
  }

  // Build cumulative distances
  const dists: number[] = [0];
  for (let i = 1; i < raw.length; i++) {
    const d = haversineMeters(raw[i - 1].lat, raw[i - 1].lon, raw[i].lat, raw[i].lon);
    dists.push(dists[i - 1] + d);
  }

  // 5-point moving-average elevation smoothing
  const smoothedEle: number[] = raw.map((_, i) => {
    let sum = 0;
    let count = 0;
    for (let k = i - 2; k <= i + 2; k++) {
      if (k >= 0 && k < raw.length) {
        sum += raw[k].ele;
        count += 1;
      }
    }
    return sum / Math.max(1, count);
  });

  // Downsample if huge (> 240 points) while keeping endpoints
  const step = Math.max(1, Math.floor(raw.length / 220));
  const points: RoutePoint[] = [];
  let gain = 0;
  let maxGrade = 0;

  for (let i = 0; i < raw.length; i += step) {
    const prevIdx = Math.max(0, i - step);
    const dDist = dists[i] - dists[prevIdx];
    const dEle = smoothedEle[i] - smoothedEle[prevIdx];
    const gradePct = dDist > 5 ? clamp((dEle / dDist) * 100, -15, 20) : 0;
    if (dEle > 0) gain += dEle;
    if (gradePct > maxGrade) maxGrade = gradePct;
    points.push({
      distanceM: Math.round(dists[i]),
      elevationM: Math.round(smoothedEle[i] * 10) / 10,
      gradePct: Math.round(gradePct * 10) / 10,
      lat: Math.round(raw[i].lat * 1e6) / 1e6,
      lon: Math.round(raw[i].lon * 1e6) / 1e6,
    });
  }

  const lastIdx = raw.length - 1;
  if (points[points.length - 1].distanceM < Math.round(dists[lastIdx])) {
    const prev = points[points.length - 1];
    const dDist = Math.max(1, dists[lastIdx] - prev.distanceM);
    const dEle = smoothedEle[lastIdx] - prev.elevationM;
    points.push({
      distanceM: Math.round(dists[lastIdx]),
      elevationM: Math.round(smoothedEle[lastIdx] * 10) / 10,
      gradePct: Math.round(clamp((dEle / dDist) * 100, -15, 20) * 10) / 10,
      lat: Math.round(raw[lastIdx].lat * 1e6) / 1e6,
      lon: Math.round(raw[lastIdx].lon * 1e6) / 1e6,
    });
  }

  const totalDist = Math.max(100, points[points.length - 1].distanceM);
  const cleanName =
    fileName.replace(/\.gpx$/i, '').replace(/[_-]+/g, ' ').trim() || 'Custom GPX Route';

  // Auto-generate a sprint near 35% and a KOM near 70%
  const sprintStart = Math.round(totalDist * 0.3);
  const sprintEnd = Math.min(totalDist, sprintStart + Math.min(600, Math.round(totalDist * 0.12)));
  const komStart = Math.round(totalDist * 0.62);
  const komEnd = Math.min(totalDist, komStart + Math.min(1200, Math.round(totalDist * 0.18)));

  return {
    id: `gpx-${Date.now()}`,
    name: cleanName,
    subtitle: 'Imported GPX elevation profile',
    theme: 'alpine',
    distanceM: totalDist,
    elevationGainM: Math.round(gain),
    maxGradePct: Math.round(maxGrade * 10) / 10,
    points,
    isCustomGpx: true,
    segments: [
      {
        id: `gpx-sp-${Date.now()}`,
        name: 'Mid-Route Sprint',
        type: 'sprint',
        startM: sprintStart,
        endM: sprintEnd,
      },
      {
        id: `gpx-kom-${Date.now()}`,
        name: 'Peak Challenge',
        type: 'kom',
        startM: komStart,
        endM: komEnd,
      },
    ],
  };
}
