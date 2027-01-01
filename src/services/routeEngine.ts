import type { ClimbCategory, RouteDefinition, RoutePoint, RouteSegment, ScenicTheme } from '../types/ride';
import { roadCurveX } from '../engine3d/world/themes';
import { haversineMeters } from '../utils/geo';
import { clamp } from '../utils/math';

export function computeAsoClimbCategory(
  lengthM: number,
  avgGradePct: number,
): ClimbCategory | null {
  if (
    !Number.isFinite(lengthM) ||
    !Number.isFinite(avgGradePct) ||
    lengthM < 500 ||
    avgGradePct < 3.0
  ) {
    return null;
  }
  const score = (lengthM / 1000) * avgGradePct * avgGradePct;
  if (score >= 600) return 'hc';
  if (score >= 300) return 'cat1';
  if (score >= 150) return 'cat2';
  if (score >= 75) return 'cat3';
  return 'cat4';
}

export function formatClimbCategoryLabel(category?: ClimbCategory): string {
  switch (category) {
    case 'hc':
      return 'HC';
    case 'cat1':
      return 'CAT 1';
    case 'cat2':
      return 'CAT 2';
    case 'cat3':
      return 'CAT 3';
    case 'cat4':
      return 'CAT 4';
    default:
      return '';
  }
}

export function formatSegmentBadgeLabel(
  seg: Pick<RouteSegment, 'type' | 'climbCategory'>,
): string {
  if (seg.type === 'kom') {
    const cat = formatClimbCategoryLabel(seg.climbCategory);
    return cat ? `${cat} KOM` : 'KOM';
  }
  return 'SPRINT';
}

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

  if (!isClosedLoop && distanceM < 0) {
    return {
      effectiveDistanceM: 0,
      progress: 0,
      lapNumber: 1,
      reversing: false,
      isClosedLoop,
    };
  }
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

function findSegmentIndex(points: readonly RoutePoint[], distanceM: number): number {
  let lo = 1;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].distanceM < distanceM) lo = mid + 1;
    else hi = mid;
  }
  return lo;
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

  if (effectiveDistanceM >= points[points.length - 1].distanceM) {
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

  const idx = findSegmentIndex(points, effectiveDistanceM);
  const prev = points[idx - 1];
  const curr = points[idx];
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
    segments: [],
  };
}

// ---------------------------------------------------------------------------
// Real-GPS 3D road curvature & canonical elevation helpers
// ---------------------------------------------------------------------------

export interface RouteCurveProfile {
  totalDistanceM: number;
  isClosedLoop: boolean;
  hasGps: boolean;
  stepM: number;
  offsetsX: Float32Array;
  curvatures: Float32Array;
}

/**
 * Derives a smooth bounded lateral road-bend profile directly from a route's
 * real `(lat, lon)` heading changes so 3D left/right curves match the real map.
 * Falls back gracefully to `hasGps = false` when GPS points are missing.
 */
export function buildRouteCurveProfile(
  route: RouteDefinition,
  _theme: ScenicTheme,
): RouteCurveProfile {
  const stepM = 10;
  const points = route.points;
  const totalDistanceM = Math.max(0, route.distanceM);
  const isClosedLoop = isClosedRouteLoop(route);
  const hasGps =
    points.length >= 2 &&
    totalDistanceM > 20 &&
    points.every((p) => hasFiniteCoord(p.lat) && hasFiniteCoord(p.lon));

  if (!hasGps) {
    return {
      totalDistanceM,
      isClosedLoop,
      hasGps: false,
      stepM,
      offsetsX: new Float32Array(0),
      curvatures: new Float32Array(0),
    };
  }

  let latSum = 0;
  for (const p of points) latSum += p.lat!;
  const midLatRad = ((latSum / points.length) * Math.PI) / 180;
  const mPerDegLat = 111320;
  const mPerDegLon = 111320 * Math.max(0.15, Math.cos(midLatRad));
  const originLat = points[0].lat!;
  const originLon = points[0].lon!;

  const sampleCount = Math.max(3, Math.ceil(totalDistanceM / stepM) + 1);
  const east = new Float64Array(sampleCount);
  const north = new Float64Array(sampleCount);

  let segIdx = 1;
  for (let i = 0; i < sampleCount; i++) {
    const d = Math.min(totalDistanceM, i * stepM);
    while (segIdx < points.length - 1 && points[segIdx].distanceM < d) {
      segIdx += 1;
    }
    const prev = points[segIdx - 1];
    const curr = points[segIdx];
    const span = Math.max(1e-6, curr.distanceM - prev.distanceM);
    const t = clamp((d - prev.distanceM) / span, 0, 1);
    const lat = prev.lat! + (curr.lat! - prev.lat!) * t;
    const lon = prev.lon! + (curr.lon! - prev.lon!) * t;
    east[i] = (lon - originLon) * mPerDegLon;
    north[i] = (lat - originLat) * mPerDegLat;
  }

  // Segment headings in ENU plane
  const headings = new Float64Array(sampleCount - 1);
  for (let i = 0; i < sampleCount - 1; i++) {
    const de = east[i + 1] - east[i];
    const dn = north[i + 1] - north[i];
    headings[i] = Math.atan2(dn, de);
  }

  // Raw curvature kappa = dTheta / stepM (positive = left turn in +Z forward frame)
  const rawKappa = new Float64Array(sampleCount);
  for (let i = 1; i < sampleCount - 1; i++) {
    const dTheta = Math.atan2(
      Math.sin(headings[i] - headings[i - 1]),
      Math.cos(headings[i] - headings[i - 1]),
    );
    rawKappa[i] = dTheta / stepM;
  }

  // 5-point weighted smoothing kernel to remove GPS vertex kinks while keeping real bends
  const offsetsX = new Float32Array(sampleCount);
  const smoothedGpsK = new Float32Array(sampleCount);
  const headingDecay = Math.exp(-stepM / 95);
  const xDecay = Math.exp(-stepM / 140);
  let heading = 0;
  let x = 0;

  for (let i = 0; i < sampleCount; i++) {
    const k =
      0.1 * rawKappa[Math.max(0, i - 2)] +
      0.2 * rawKappa[Math.max(0, i - 1)] +
      0.4 * rawKappa[i] +
      0.2 * rawKappa[Math.min(sampleCount - 1, i + 1)] +
      0.1 * rawKappa[Math.min(sampleCount - 1, i + 2)];

    const clampedK = clamp(k, -0.045, 0.045);
    smoothedGpsK[i] = clampedK;
    heading = (heading + clampedK * stepM) * headingDecay;
    const clampedH = clamp(heading, -0.72, 0.72);
    x = (x + Math.sin(clampedH) * stepM) * xDecay;
    offsetsX[i] = clamp(x, -28, 28);
  }

  // Derive smoothed curvature locked to the visible 3D curve (aligned with GPS curvature)
  const combinedK = new Float32Array(sampleCount);
  const invStepSq = 1 / (stepM * stepM);
  for (let i = 0; i < sampleCount; i++) {
    const iPrev = isClosedLoop ? (i - 1 + sampleCount) % sampleCount : Math.max(0, i - 1);
    const iNext = isClosedLoop ? (i + 1) % sampleCount : Math.min(sampleCount - 1, i + 1);
    const d2x =
      iPrev !== i && iNext !== i
        ? (offsetsX[iNext] - 2 * offsetsX[i] + offsetsX[iPrev]) * invStepSq
        : 0;
    const gpsK = smoothedGpsK[i];
    const alignedGpsK = d2x * gpsK > 0 ? gpsK : 0;
    combinedK[i] = clamp(d2x * 0.72 + alignedGpsK * 0.28, -0.045, 0.045);
  }

  const curvatures = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const at = (idx: number) =>
      isClosedLoop
        ? combinedK[(idx + sampleCount) % sampleCount]
        : combinedK[clamp(idx, 0, sampleCount - 1)];
    curvatures[i] =
      0.1 * at(i - 2) +
      0.2 * at(i - 1) +
      0.4 * at(i) +
      0.2 * at(i + 1) +
      0.1 * at(i + 2);
  }

  return {
    totalDistanceM,
    isClosedLoop,
    hasGps: true,
    stepM,
    offsetsX,
    curvatures,
  };
}

/**
 * Samples signed visual road curvature `kappa` (rad/m; positive bends toward `+X`,
 * negative bends toward `-X`) at `canonicalDistM`. Smoothly tapers to 0 beyond
 * open-route endpoints so straightaways past Start/Finish arches level out cleanly.
 */
export function sampleRouteCurvature(
  profile: RouteCurveProfile,
  canonicalDistM: number,
  theme: ScenicTheme,
): number {
  if (!profile.hasGps || profile.curvatures.length < 2 || profile.totalDistanceM <= 0) {
    const h = 10;
    const xm = roadCurveX(canonicalDistM - h, theme);
    const x0 = roadCurveX(canonicalDistM, theme);
    const xp = roadCurveX(canonicalDistM + h, theme);
    return clamp((xp - 2 * x0 + xm) / (h * h), -0.045, 0.045);
  }

  const arr = profile.curvatures;
  const maxIdx = arr.length - 1;
  const totalD = profile.totalDistanceM;

  if (profile.isClosedLoop) {
    const wrapped = ((canonicalDistM % totalD) + totalD) % totalD;
    const f = wrapped / profile.stepM;
    const i0 = Math.min(maxIdx, Math.floor(f));
    const i1 = (i0 + 1) % arr.length;
    const t = f - Math.floor(f);
    return arr[i0] + (arr[i1] - arr[i0]) * t;
  }

  if (canonicalDistM < 0) {
    return arr[0] * Math.exp(-Math.abs(canonicalDistM) / 35);
  }
  if (canonicalDistM > totalD) {
    return arr[maxIdx] * Math.exp(-Math.abs(canonicalDistM - totalD) / 35);
  }

  const f = canonicalDistM / profile.stepM;
  const i0 = Math.min(maxIdx - 1, Math.max(0, Math.floor(f)));
  const t = clamp(f - i0, 0, 1);
  return arr[i0] + (arr[i0 + 1] - arr[i0]) * t;
}

/**
 * Computes road superelevation bank angle in radians (`[-0.13, +0.13]` ≈ `±7.5°`),
 * sharing sign with `signedKappa` so the inside edge drops and the surface normal
 * tilts toward the center of the corner.
 */
export function computeRoadBankAngleRad(signedKappa: number): number {
  return clamp(signedKappa * 5.2, -0.13, 0.13);
}

/**
 * Computes physics-based rider corner lean angle (`leanGroup.rotation.z`, clamped
 * to `±0.44` rad ≈ `±25°`). Negative `leanRad` tilts `+Y` toward `+X` (screen left)
 * when `signedKappa > 0`, matching `riderPose.ts` head look-in and level-horizon logic.
 */
export function computeCornerLeanRad(
  signedKappa: number,
  speedMps: number,
  bankRad?: number,
): number {
  const b = bankRad ?? computeRoadBankAngleRad(signedKappa);
  if (Math.abs(signedKappa) < 1e-6 && Math.abs(b) < 1e-6) return 0;
  const v = Math.max(0, speedMps);
  const centripetal = Math.atan((v * v * Math.abs(signedKappa) * 1.35) / 9.81);
  const mag = clamp(centripetal + Math.abs(b) * 0.6, 0, 0.44);
  return -Math.sign(signedKappa || b) * mag;
}

/**
 * Samples bounded lateral road offset X at `canonicalDistM` along the route.
 * Extrapolates smoothly past endpoints on open routes so the ribbon extends
 * cleanly behind Start and beyond the Finish turnaround gantry.
 */
export function sampleRouteCurveX(
  profile: RouteCurveProfile,
  canonicalDistM: number,
  theme: ScenicTheme,
): number {
  if (!profile.hasGps || profile.offsetsX.length < 2 || profile.totalDistanceM <= 0) {
    return roadCurveX(canonicalDistM, theme);
  }

  const arr = profile.offsetsX;
  const maxIdx = arr.length - 1;
  const totalD = profile.totalDistanceM;

  if (profile.isClosedLoop) {
    const wrapped = ((canonicalDistM % totalD) + totalD) % totalD;
    const f = wrapped / profile.stepM;
    const i0 = Math.min(maxIdx, Math.floor(f));
    const i1 = (i0 + 1) % arr.length;
    const t = f - Math.floor(f);
    return arr[i0] + (arr[i1] - arr[i0]) * t;
  }

  if (canonicalDistM < 0) {
    const slope = (arr[1] - arr[0]) / profile.stepM;
    const ext = Math.tanh(canonicalDistM / 90) * 90;
    return clamp(arr[0] + slope * ext, -32, 32);
  }

  if (canonicalDistM > totalD) {
    const slope = (arr[maxIdx] - arr[maxIdx - 1]) / profile.stepM;
    const ext = Math.tanh((canonicalDistM - totalD) / 90) * 90;
    return clamp(arr[maxIdx] + slope * ext, -32, 32);
  }

  const f = canonicalDistM / profile.stepM;
  const i0 = Math.min(maxIdx - 1, Math.max(0, Math.floor(f)));
  const t = clamp(f - i0, 0, 1);
  return arr[i0] + (arr[i0 + 1] - arr[i0]) * t;
}

/**
 * Samples elevation directly at `canonicalDistM` along the route, extending
 * tangentially past `[0, route.distanceM]` so terrain behind Start and past
 * the Finish turnaround gantry never folds in a V-shape.
 */
export function sampleCanonicalElevation(
  route: RouteDefinition,
  canonicalDistM: number,
): number {
  const points = route.points;
  if (points.length === 0) return 0;
  if (points.length === 1) return points[0].elevationM;

  const first = points[0];
  const last = points[points.length - 1];

  if (canonicalDistM <= first.distanceM) {
    const next = points[1];
    const span = Math.max(1, next.distanceM - first.distanceM);
    const slope = clamp((next.elevationM - first.elevationM) / span, -0.14, 0.14);
    const over = first.distanceM - canonicalDistM;
    return first.elevationM - slope * Math.tanh(over / 160) * 160;
  }

  if (canonicalDistM >= last.distanceM) {
    const prev = points[points.length - 2];
    const span = Math.max(1, last.distanceM - prev.distanceM);
    const slope = clamp((last.elevationM - prev.elevationM) / span, -0.14, 0.14);
    const over = canonicalDistM - last.distanceM;
    return last.elevationM + slope * Math.tanh(over / 160) * 160;
  }

  const idx = findSegmentIndex(points, canonicalDistM);
  const prev = points[idx - 1];
  const curr = points[idx];
  const span = Math.max(1, curr.distanceM - prev.distanceM);
  const t = (canonicalDistM - prev.distanceM) / span;
  return prev.elevationM + (curr.elevationM - prev.elevationM) * t;
}
