import type { RouteDefinition } from '../types/ride';
import { REAL_MAP_LAKES, type RealTerrainTrackId } from '../data/realTerrainData';
import { GRADE_COLOR_BUCKETS } from './powerZones';
import { isClosedRouteLoop, resolveRouteDistance, sampleRouteAtDistance } from './routeEngine';

export const METERS_PER_MILE = 1609.344;
export const SCALED_MAP_RADIUS_M = 1000;
export const SCALED_PROFILE_SPAN_M = METERS_PER_MILE;
export const SCALED_PROFILE_RIDER_FRAC = 1 / 3;

const METERS_PER_DEG_LAT = 111320;
const MIN_SCALED_ELE_SPAN_M = 20;

export interface ProjectedPoint {
  x: number;
  y: number;
  distanceM: number;
  gradePct: number;
  elevationM: number;
}

export interface ProjectedSegmentPath {
  id: string;
  name: string;
  type: 'sprint' | 'kom';
  pathD: string;
  startPoint: { x: number; y: number };
}

export interface ProjectedWaterPolygon {
  id: string;
  name: string;
  color: string;
  strokeColor: string;
  pathD: string;
  labelPoint: { x: number; y: number };
}

export interface RouteMapProjection {
  hasGps: boolean;
  isClosedLoop: boolean;
  pxPerMeter: number;
  points: ProjectedPoint[];
  fullPathD: string;
  gradeBuckets: Array<{ color: string; pathD: string }>;
  segments: ProjectedSegmentPath[];
  waterPolygons: ProjectedWaterPolygon[];
  projectDistance: (distanceM: number) => {
    x: number;
    y: number;
    headingDeg: number;
    lat?: number;
    lon?: number;
    elevationM: number;
    gradePct: number;
  };
}

export interface ScaledMapTransform {
  cx: number;
  cy: number;
  zoom: number;
  ringRadiusPx: number;
  innerRingRadiusPx: number;
  svgTransform: string;
  toScreen: (pt: { x: number; y: number }) => { x: number; y: number };
  isWithinRadius: (pt: { x: number; y: number }) => boolean;
}

export interface ScaledElevationSample {
  frac: number;
  offsetM: number;
  effectiveDistanceM: number;
  elevationM: number;
  gradePct: number;
}

export interface ScaledElevationSegmentBand {
  key: string;
  id: string;
  type: 'sprint' | 'kom';
  startFrac: number;
  endFrac: number;
}

export interface ScaledElevationWindow {
  samples: ScaledElevationSample[];
  minEle: number;
  maxEle: number;
  riderFrac: number;
  riderElevationM: number;
  ghost: { frac: number; elevationM: number } | null;
  segments: ScaledElevationSegmentBand[];
  spanM: number;
}

function gradeToColor(gradePct: number): string {
  for (const bucket of GRADE_COLOR_BUCKETS) {
    if (gradePct < bucket.max) return bucket.color;
  }
  return GRADE_COLOR_BUCKETS[GRADE_COLOR_BUCKETS.length - 1].color;
}

function buildPolylinePath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  return coords
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
}

function hasFiniteGps(lat: number | undefined, lon: number | undefined): lat is number {
  return (
    typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon)
  );
}

/**
 * Projects a route's GPS coordinates (or distance/elevation fallback) into a
 * uniform-aspect 2D SVG viewport, preserving true geographic proportions.
 */
export function buildRouteMapProjection(
  route: RouteDefinition,
  width: number,
  height: number,
  padding = 14,
): RouteMapProjection {
  const rawPoints = route.points;
  const usableW = Math.max(1, width - padding * 2);
  const usableH = Math.max(1, height - padding * 2);

  if (rawPoints.length < 2) {
    const cx = width / 2;
    const cy = height / 2;
    return {
      hasGps: false,
      isClosedLoop: false,
      pxPerMeter: 1,
      points: [],
      fullPathD: '',
      gradeBuckets: [],
      segments: [],
      waterPolygons: [],
      projectDistance: (distanceM: number) => {
        const s = sampleRouteAtDistance(route, distanceM);
        return {
          x: cx,
          y: cy,
          headingDeg: 0,
          lat: s.lat,
          lon: s.lon,
          elevationM: s.elevationM,
          gradePct: s.gradePct,
        };
      },
    };
  }

  const last = rawPoints[rawPoints.length - 1];
  const hasGps = rawPoints.every((p) => hasFiniteGps(p.lat, p.lon));

  let isClosedLoop = false;
  let pxPerMeter = 1;
  let gpsBounds: { minLat: number; maxLat: number; minLon: number; maxLon: number } | null = null;
  let toSvg: (
    lat: number | undefined,
    lon: number | undefined,
    distanceM: number,
    elevationM: number,
  ) => {
    x: number;
    y: number;
  };

  if (hasGps) {
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;

    for (const p of rawPoints) {
      if (p.lat! < minLat) minLat = p.lat!;
      if (p.lat! > maxLat) maxLat = p.lat!;
      if (p.lon! < minLon) minLon = p.lon!;
      if (p.lon! > maxLon) maxLon = p.lon!;
    }
    gpsBounds = { minLat, maxLat, minLon, maxLon };

    const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
    const cosLat = Math.max(0.2, Math.cos(midLatRad));

    const minRawX = minLon * cosLat;
    const maxRawX = maxLon * cosLat;
    const minRawY = -maxLat; // North = smaller SVG y
    const maxRawY = -minLat;

    const spanX = Math.max(1e-7, maxRawX - minRawX);
    const spanY = Math.max(1e-7, maxRawY - minRawY);
    const scale = Math.min(usableW / spanX, usableH / spanY);
    const drawnW = spanX * scale;
    const drawnH = spanY * scale;
    const offsetX = padding + (usableW - drawnW) / 2;
    const offsetY = padding + (usableH - drawnH) / 2;

    isClosedLoop = isClosedRouteLoop(route);
    pxPerMeter = scale / METERS_PER_DEG_LAT;

    toSvg = (lat, lon) => ({
      x: offsetX + ((lon ?? minLon) * cosLat - minRawX) * scale,
      y: offsetY + (-(lat ?? minLat) - minRawY) * scale,
    });
  } else {
    const maxDist = Math.max(1, route.distanceM, last.distanceM);
    let minEle = Infinity;
    let maxEle = -Infinity;
    for (const p of rawPoints) {
      if (p.elevationM < minEle) minEle = p.elevationM;
      if (p.elevationM > maxEle) maxEle = p.elevationM;
    }
    const eleSpan = Math.max(10, maxEle - minEle);
    pxPerMeter = usableW / maxDist;

    toSvg = (_lat, _lon, distanceM, elevationM) => ({
      x: padding + (Math.max(0, Math.min(maxDist, distanceM)) / maxDist) * usableW,
      y: padding + (1 - (elevationM - minEle) / eleSpan) * usableH,
    });
  }

  const points: ProjectedPoint[] = rawPoints.map((p) => {
    const { x, y } = toSvg(p.lat, p.lon, p.distanceM, p.elevationM);
    return {
      x,
      y,
      distanceM: p.distanceM,
      gradePct: p.gradePct,
      elevationM: p.elevationM,
    };
  });

  const fullPathD = buildPolylinePath(points);

  // Group consecutive edges by slope color bucket for minimal SVG DOM nodes
  const bucketCmds = new Map<string, string[]>();
  for (const b of GRADE_COLOR_BUCKETS) bucketCmds.set(b.color, []);

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const color = gradeToColor((prev.gradePct + curr.gradePct) / 2);
    const cmds = bucketCmds.get(color)!;
    cmds.push(`M ${prev.x.toFixed(1)} ${prev.y.toFixed(1)} L ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`);
  }

  const gradeBuckets = GRADE_COLOR_BUCKETS.map((b) => ({
    color: b.color,
    pathD: (bucketCmds.get(b.color) ?? []).join(' '),
  })).filter((b) => b.pathD.length > 0);

  // Slice segment sub-paths along route distance
  const segments: ProjectedSegmentPath[] = route.segments.map((seg) => {
    const startSample = sampleRouteAtDistance(route, seg.startM);
    const endSample = sampleRouteAtDistance(route, seg.endM);
    const startPt = toSvg(startSample.lat, startSample.lon, seg.startM, startSample.elevationM);
    const endPt = toSvg(endSample.lat, endSample.lon, seg.endM, endSample.elevationM);

    const middlePts = points
      .filter((p) => p.distanceM > seg.startM && p.distanceM < seg.endM)
      .map((p) => ({ x: p.x, y: p.y }));

    const segCoords = [startPt, ...middlePts, endPt];
    return {
      id: seg.id,
      name: seg.name,
      type: seg.type,
      pathD: buildPolylinePath(segCoords),
      startPoint: startPt,
    };
  });

  const routeLen = Math.max(1, route.distanceM);
  const lookStep = Math.max(15, routeLen * 0.004);

  const projectDistance = (distanceM: number) => {
    const here = sampleRouteAtDistance(route, distanceM);
    const hereDist = here.progress * routeLen;
    const herePt = toSvg(here.lat, here.lon, hereDist, here.elevationM);

    const ahead = sampleRouteAtDistance(route, distanceM + lookStep);
    const aheadDist = ahead.progress * routeLen;
    const aheadPt = toSvg(ahead.lat, ahead.lon, aheadDist, ahead.elevationM);

    let dx = aheadPt.x - herePt.x;
    let dy = aheadPt.y - herePt.y;

    if (Math.hypot(dx, dy) < 0.05) {
      const behind = sampleRouteAtDistance(route, Math.max(0, distanceM - 20));
      const behindDist = behind.progress * routeLen;
      const behindPt = toSvg(behind.lat, behind.lon, behindDist, behind.elevationM);
      dx = herePt.x - behindPt.x;
      dy = herePt.y - behindPt.y;
    }

    const headingDeg = Math.hypot(dx, dy) >= 0.001 ? (Math.atan2(dy, dx) * 180) / Math.PI : 0;

    return {
      x: herePt.x,
      y: herePt.y,
      headingDeg,
      lat: here.lat,
      lon: here.lon,
      elevationM: here.elevationM,
      gradePct: here.gradePct,
    };
  };

  const waterPolygons: ProjectedWaterPolygon[] = [];
  if (hasGps && gpsBounds) {
    const lakes = REAL_MAP_LAKES[route.theme as RealTerrainTrackId];
    if (lakes) {
      const padDeg = 0.05;
      for (const lake of lakes) {
        const [lLat, lLon] = lake.labelAt;
        if (
          lLat < gpsBounds.minLat - padDeg ||
          lLat > gpsBounds.maxLat + padDeg ||
          lLon < gpsBounds.minLon - padDeg ||
          lLon > gpsBounds.maxLon + padDeg
        ) {
          continue;
        }
        const projected = lake.coords.map(([lat, lon]) => toSvg(lat, lon, 0, 0));
        if (projected.length < 3) continue;
        waterPolygons.push({
          id: lake.id,
          name: lake.name,
          color: lake.color,
          strokeColor: lake.strokeColor,
          pathD: `${buildPolylinePath(projected)} Z`,
          labelPoint: toSvg(lLat, lLon, 0, 0),
        });
      }
    }
  }

  return {
    hasGps,
    isClosedLoop,
    pxPerMeter,
    points,
    fullPathD,
    gradeBuckets,
    segments,
    waterPolygons,
    projectDistance,
  };
}

/**
 * Computes an SVG zoom/pan transform centered on the rider so that `radiusM`
 * fits cleanly inside a circular viewport ring centered at (width/2, height/2).
 */
export function computeScaledMapTransform(
  proj: RouteMapProjection,
  riderPt: { x: number; y: number },
  width: number,
  height: number,
  radiusM = SCALED_MAP_RADIUS_M,
): ScaledMapTransform {
  const cx = width / 2;
  const cy = height / 2;
  const ringRadiusPx = Math.min(width, height) * 0.46;
  const innerRingRadiusPx = ringRadiusPx * 0.5;
  const radiusPxInBase = Math.max(1e-6, radiusM * proj.pxPerMeter);
  const zoom = ringRadiusPx / radiusPxInBase;
  const svgTransform = `translate(${cx.toFixed(2)}, ${cy.toFixed(2)}) scale(${zoom.toFixed(4)}) translate(${(-riderPt.x).toFixed(2)}, ${(-riderPt.y).toFixed(2)})`;

  const toScreen = (pt: { x: number; y: number }) => ({
    x: cx + (pt.x - riderPt.x) * zoom,
    y: cy + (pt.y - riderPt.y) * zoom,
  });

  const isWithinRadius = (pt: { x: number; y: number }) =>
    Math.hypot(pt.x - riderPt.x, pt.y - riderPt.y) * zoom <= ringRadiusPx + 0.5;

  return {
    cx,
    cy,
    zoom,
    ringRadiusPx,
    innerRingRadiusPx,
    svgTransform,
    toScreen,
    isWithinRadius,
  };
}

/**
 * Samples a direction-aware elevation window around `distanceM`, placing the
 * rider at `riderFrac` (default 1/3) so behind is left and ahead is right.
 */
export function buildScaledElevationWindow(
  route: RouteDefinition,
  distanceM: number,
  ghostDistanceM: number,
  spanM = SCALED_PROFILE_SPAN_M,
  riderFrac = SCALED_PROFILE_RIDER_FRAC,
  sampleCount = 72,
): ScaledElevationWindow {
  const behindM = spanM * riderFrac;
  const aheadM = spanM * (1 - riderFrac);
  const isClosedLoop = isClosedRouteLoop(route);
  const routeLen = Math.max(1, route.distanceM);

  const offsets: number[] = [];
  for (let i = 0; i <= sampleCount; i++) {
    const offsetM = -behindM + (i / sampleCount) * spanM;
    if (!isClosedLoop && distanceM + offsetM < 0) continue;
    offsets.push(offsetM);
  }

  if (!isClosedLoop && distanceM >= 0 && distanceM < behindM) {
    const startOffset = -distanceM;
    if (!offsets.some((o) => Math.abs(o - startOffset) < 1e-3)) {
      offsets.push(startOffset);
    }
  }

  if (!offsets.some((o) => Math.abs(o) < 1e-3)) {
    offsets.push(0);
  }

  offsets.sort((a, b) => a - b);

  const samples: ScaledElevationSample[] = offsets.map((offsetM) => {
    const sampleDistM = distanceM + offsetM;
    const sample = sampleRouteAtDistance(route, sampleDistM);
    const resolved = resolveRouteDistance(route, sampleDistM);
    const frac = Math.max(0, Math.min(1, (offsetM + behindM) / spanM));
    return {
      frac,
      offsetM,
      effectiveDistanceM: resolved.effectiveDistanceM,
      elevationM: sample.elevationM,
      gradePct: sample.gradePct,
    };
  });

  const riderElevationM = sampleRouteAtDistance(route, distanceM).elevationM;

  let minEle = riderElevationM;
  let maxEle = riderElevationM;
  for (const s of samples) {
    if (s.elevationM < minEle) minEle = s.elevationM;
    if (s.elevationM > maxEle) maxEle = s.elevationM;
  }

  let displayMinEle = minEle;
  let displayMaxEle = maxEle;
  if (maxEle - minEle < MIN_SCALED_ELE_SPAN_M) {
    const midEle = (minEle + maxEle) / 2;
    displayMinEle = midEle - MIN_SCALED_ELE_SPAN_M / 2;
    displayMaxEle = midEle + MIN_SCALED_ELE_SPAN_M / 2;
  }

  const segments: ScaledElevationSegmentBand[] = [];
  for (const seg of route.segments) {
    let runStart: number | null = null;
    let runEnd: number | null = null;
    let bandIdx = 0;

    for (const s of samples) {
      const inside = s.effectiveDistanceM >= seg.startM && s.effectiveDistanceM <= seg.endM;
      if (inside) {
        if (runStart === null) {
          runStart = s.frac;
        }
        runEnd = s.frac;
      } else if (runStart !== null && runEnd !== null) {
        segments.push({
          key: `${seg.id}-${bandIdx++}`,
          id: seg.id,
          type: seg.type,
          startFrac: runStart,
          endFrac: runEnd,
        });
        runStart = null;
        runEnd = null;
      }
    }

    if (runStart !== null && runEnd !== null) {
      segments.push({
        key: `${seg.id}-${bandIdx++}`,
        id: seg.id,
        type: seg.type,
        startFrac: runStart,
        endFrac: runEnd,
      });
    }
  }

  let ghostOffsetM = ghostDistanceM - distanceM;
  if (isClosedLoop) {
    let delta = (((ghostDistanceM - distanceM) % routeLen) + routeLen) % routeLen;
    if (delta > routeLen / 2) delta -= routeLen;
    ghostOffsetM = delta;
  }

  const ghost =
    ghostOffsetM >= -behindM && ghostOffsetM <= aheadM && (isClosedLoop || ghostDistanceM >= 0)
      ? {
          frac: (ghostOffsetM + behindM) / spanM,
          elevationM: sampleRouteAtDistance(route, ghostDistanceM).elevationM,
        }
      : null;

  return {
    samples,
    minEle: displayMinEle,
    maxEle: displayMaxEle,
    riderFrac,
    riderElevationM,
    ghost,
    segments,
    spanM,
  };
}
