import type { RouteDefinition, RoutePoint, ScenicTheme, WorkoutDefinition } from '../types/ride';
import { haversineMeters } from '../utils/geo';
import { clamp } from '../utils/math';
import { formatSegmentBadgeLabel, sampleCanonicalElevation } from '../services/routeEngine';
import { REAL_ROAD_TRACKS, type RealRoadTuple } from './realRoadData';

function buildRealRoadRoute(
  track: readonly RealRoadTuple[],
): { points: RoutePoint[]; distanceM: number; elevationGainM: number; maxGradePct: number } {
  const points: RoutePoint[] = [];
  let cumDistM = 0;
  let gain = 0;
  let maxGrade = 0;

  for (let i = 0; i < track.length; i++) {
    const [lat, lon, elevationM] = track[i];
    let gradePct = 0;
    if (i > 0) {
      const [prevLat, prevLon, prevEle] = track[i - 1];
      const segM = haversineMeters(prevLat, prevLon, lat, lon);
      cumDistM += segM;
      const dDist = Math.max(1, segM);
      const dEle = elevationM - prevEle;
      gradePct = Math.round((dEle / dDist) * 1000) / 10;
      if (dEle > 0) gain += dEle;
      if (gradePct > maxGrade) maxGrade = gradePct;
    }

    points.push({
      distanceM: Math.round(cumDistM),
      elevationM: Math.round(elevationM * 10) / 10,
      gradePct,
      lat,
      lon,
    });
  }

  const distanceM = Math.max(1, Math.round(cumDistM));
  if (points.length > 0) {
    points[points.length - 1].distanceM = distanceM;
  }

  return {
    points,
    distanceM,
    elevationGainM: Math.round(gain),
    maxGradePct: Math.round(maxGrade * 10) / 10,
  };
}

const alpine = buildRealRoadRoute(REAL_ROAD_TRACKS.alpine);
const kyoto = buildRealRoadRoute(REAL_ROAD_TRACKS.kyoto);

export const BUILT_IN_ROUTES: RouteDefinition[] = [
  {
    id: 'alpine-sunrise',
    name: 'Grimsel Pass — Swiss Alps',
    subtitle: 'Handegg → Grimsel Summit • Real Route 6 switchbacks • Out & back',
    theme: 'alpine',
    thumbnailUrl: '/images/routes/grimsel-pass.webp',
    distanceM: alpine.distanceM,
    elevationGainM: alpine.elevationGainM,
    maxGradePct: alpine.maxGradePct,
    points: alpine.points,
    segments: [
      {
        id: 'alp-handegg-sprint',
        name: 'Handegg Valley Sprint',
        type: 'sprint',
        startM: 400,
        endM: 750,
      },
      {
        id: 'alp-handegg-kom',
        name: 'Handegg Gorge KOM',
        type: 'kom',
        climbCategory: 'cat1',
        startM: 1000,
        endM: 5050,
      },
      {
        id: 'alp-summit-kom',
        name: 'Grimsel Summit KOM',
        type: 'kom',
        climbCategory: 'cat2',
        startM: 8450,
        endM: Math.min(11500, alpine.distanceM - 120),
      },
    ],
  },
  {
    id: 'kyoto-bamboo',
    name: 'Kyoto — Arashiyama Parkway',
    subtitle: 'Arashiyama → Ogura Ridge → Takao • Cedar & bamboo climb • Out & back',
    theme: 'kyoto',
    thumbnailUrl: '/images/routes/kyoto-arashiyama.webp',
    distanceM: kyoto.distanceM,
    elevationGainM: kyoto.elevationGainM,
    maxGradePct: kyoto.maxGradePct,
    points: kyoto.points,
    segments: [
      { id: 'kyo-kom-1', name: 'Sagano Foothills Ascent', type: 'kom', startM: 1500, endM: 2900 },
      { id: 'kyo-sprint-1', name: 'Kiyotaki Valley Sprint', type: 'sprint', startM: 3900, endM: 4600 },
      { id: 'kyo-kom-2', name: 'Takao Cedar Ridge KOM', type: 'kom', startM: 5600, endM: Math.min(7600, kyoto.distanceM - 250) },
    ],
  },
];

export const BUILT_IN_WORKOUTS: WorkoutDefinition[] = [
  {
    id: 'z2-scenic',
    name: 'Zone 2 Scenic Endurance',
    description: 'Steady aerobic cruise (68–73% FTP) with 3 gentle cadence openers.',
    totalSec: 1200,
    blocks: [
      { label: 'Easy Warm-Up', durationSec: 180, ftpFactor: 0.56 },
      { label: 'Aerobic Cruise', durationSec: 300, ftpFactor: 0.68 },
      { label: 'Cadence Opener 1', durationSec: 20, ftpFactor: 0.92 },
      { label: 'Steady Z2', durationSec: 160, ftpFactor: 0.7 },
      { label: 'Cadence Opener 2', durationSec: 20, ftpFactor: 0.95 },
      { label: 'Steady Z2', durationSec: 160, ftpFactor: 0.72 },
      { label: 'Cadence Opener 3', durationSec: 20, ftpFactor: 0.98 },
      { label: 'Aerobic Finish', durationSec: 220, ftpFactor: 0.7 },
      { label: 'Cool-Down', durationSec: 120, ftpFactor: 0.52 },
    ],
  },
  {
    id: 'over-under',
    name: 'Over-Under Mountain Surge',
    description: 'Alternating 92% / 106% FTP blocks that teach climbing rhythm.',
    totalSec: 1080,
    blocks: [
      { label: 'Warm-Up', durationSec: 180, ftpFactor: 0.6 },
      { label: 'Under Tempo', durationSec: 120, ftpFactor: 0.92 },
      { label: 'Over Surge', durationSec: 60, ftpFactor: 1.06 },
      { label: 'Under Tempo', durationSec: 120, ftpFactor: 0.92 },
      { label: 'Over Surge', durationSec: 60, ftpFactor: 1.06 },
      { label: 'Active Float', durationSec: 90, ftpFactor: 0.62 },
      { label: 'Under Tempo', durationSec: 120, ftpFactor: 0.92 },
      { label: 'Over Surge', durationSec: 60, ftpFactor: 1.06 },
      { label: 'Under Tempo', durationSec: 120, ftpFactor: 0.92 },
      { label: 'Cool-Down', durationSec: 150, ftpFactor: 0.52 },
    ],
  },
];

export const YOUTUBE_POV_PRESETS = [
  {
    title: 'Grimsel Pass Climb POV (4K)',
    videoId: 'GawrHqF4zw0',
    note: 'Innertkirchen to Grimsel Pass summit climb in the Swiss Alps (4K).',
  },
  {
    title: 'Swiss Alps — Zermatt POV (4K)',
    videoId: 'ZrysTsGd6lM',
    note: 'Zermatt to the Matterhorn, Switzerland virtual ride.',
  },
  {
    title: 'Dolomites Climb POV (4K)',
    videoId: 'a8vp2fljpuo',
    note: 'Passo Fedaia 4K climb in the Italian Dolomites.',
  },
  {
    title: 'Kyoto Cycling POV (4K)',
    videoId: 'QyCybordn70',
    note: 'Kyoto scenic ride through Kiyomizu-dera & Gion in 4K.',
  },
];

const THEME_THUMBNAIL_URLS: Readonly<Record<ScenicTheme, string>> = {
  alpine: '/images/routes/grimsel-pass.webp',
  coastal: '/images/routes/pacific-coastal.webp',
  kyoto: '/images/routes/kyoto-arashiyama.webp',
};

/**
 * Resolves the background picture URL for a route selector card.
 * Custom GPX routes intentionally have no background picture (`null`).
 */
export function resolveRouteThumbnailUrl(
  route: Pick<RouteDefinition, 'thumbnailUrl' | 'theme' | 'isCustomGpx'>,
): string | null {
  if (route.isCustomGpx) {
    return null;
  }
  if (route.thumbnailUrl && route.thumbnailUrl.trim().length > 0) {
    return route.thumbnailUrl;
  }
  return THEME_THUMBNAIL_URLS[route.theme];
}

export interface RouteSegmentSummary {
  id: string;
  name: string;
  type: 'sprint' | 'kom';
  badgeLabel: string;
  startM: number;
  endM: number;
  lengthM: number;
  startFrac: number;
  endFrac: number;
  elevDeltaM: number;
  avgGradePct: number;
}

/**
 * Summarizes curated route segments with normalized horizontal bounds and grade metrics
 * for the Route Profile card page.
 */
export function summarizeRouteSegments(route: RouteDefinition): RouteSegmentSummary[] {
  const totalDist = Math.max(1, route.distanceM);
  return route.segments.map((seg) => {
    const startM = clamp(seg.startM, 0, totalDist);
    const endM = clamp(seg.endM, startM, totalDist);
    const lengthM = Math.max(1, endM - startM);
    const startEle = sampleCanonicalElevation(route, startM);
    const endEle = sampleCanonicalElevation(route, endM);
    const elevDeltaM = Math.round(endEle - startEle);
    const avgGradePct = Math.round(((endEle - startEle) / lengthM) * 1000) / 10;
    return {
      id: seg.id,
      name: seg.name,
      type: seg.type,
      badgeLabel: formatSegmentBadgeLabel(seg),
      startM,
      endM,
      lengthM,
      startFrac: clamp(startM / totalDist, 0, 1),
      endFrac: clamp(endM / totalDist, 0, 1),
      elevDeltaM,
      avgGradePct,
    };
  });
}

/**
 * Samples up to 48 points from a route elevation profile into an SVG sparkline/profile.
 * Uses a minimum 60 m vertical range so flat routes render calmly without spikes.
 */
export function buildRouteSparklinePoints(
  points: readonly RoutePoint[],
  width: number = 240,
  height: number = 32,
): { linePoints: string; areaPath: string; minEle: number; maxEle: number } | null {
  if (points.length < 2) return null;

  const targetCount = Math.min(48, points.length);
  const sampled: RoutePoint[] = [];
  for (let i = 0; i < targetCount; i++) {
    const idx = Math.round((i / (targetCount - 1)) * (points.length - 1));
    sampled.push(points[idx]);
  }

  let minEle = Infinity;
  let maxEle = -Infinity;
  for (const pt of sampled) {
    if (pt.elevationM < minEle) minEle = pt.elevationM;
    if (pt.elevationM > maxEle) maxEle = pt.elevationM;
  }
  const rawSpan = Math.max(0, maxEle - minEle);
  const span = Math.max(60, rawSpan);
  const padTop = 4;
  const padBottom = 3;
  const usableH = Math.max(4, height - padTop - padBottom);
  const baseOffset = rawSpan < 60 ? (60 - rawSpan) * 0.5 : 0;

  const coords = sampled.map((pt, i) => {
    const x = Math.round(((i / (sampled.length - 1)) * width) * 10) / 10;
    const norm = (pt.elevationM - minEle + baseOffset) / span;
    const y = Math.round((height - padBottom - norm * usableH) * 10) / 10;
    return [x, y] as const;
  });

  const linePoints = coords.map(([x, y]) => `${x},${y}`).join(' ');
  const areaPath = `M0,${height} ${coords.map(([x, y]) => `L${x},${y}`).join(' ')} L${width},${height} Z`;
  return { linePoints, areaPath, minEle, maxEle };
}

import { ZONE_PRESETS } from '../services/powerZones';

export { ZONE_PRESETS };
