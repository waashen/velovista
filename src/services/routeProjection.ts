import type { RouteDefinition } from '../types/ride';
import { isClosedRouteLoop, sampleRouteAtDistance } from './routeEngine';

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

export interface RouteMapProjection {
  hasGps: boolean;
  isClosedLoop: boolean;
  points: ProjectedPoint[];
  fullPathD: string;
  gradeBuckets: Array<{ color: string; pathD: string }>;
  segments: ProjectedSegmentPath[];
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

const GRADE_BUCKETS = [
  { max: 2.5, color: '#64748b' }, // Flat / Descent
  { max: 5.5, color: '#38bdf8' }, // Rolling
  { max: 8.5, color: '#f59e0b' }, // Climb
  { max: Number.POSITIVE_INFINITY, color: '#f43f5e' }, // Steep
];

function gradeToColor(gradePct: number): string {
  for (const bucket of GRADE_BUCKETS) {
    if (gradePct < bucket.max) return bucket.color;
  }
  return GRADE_BUCKETS[GRADE_BUCKETS.length - 1].color;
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
      points: [],
      fullPathD: '',
      gradeBuckets: [],
      segments: [],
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
  for (const b of GRADE_BUCKETS) bucketCmds.set(b.color, []);

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const color = gradeToColor((prev.gradePct + curr.gradePct) / 2);
    const cmds = bucketCmds.get(color)!;
    cmds.push(`M ${prev.x.toFixed(1)} ${prev.y.toFixed(1)} L ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`);
  }

  const gradeBuckets = GRADE_BUCKETS.map((b) => ({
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

  return {
    hasGps,
    isClosedLoop,
    points,
    fullPathD,
    gradeBuckets,
    segments,
    projectDistance,
  };
}
