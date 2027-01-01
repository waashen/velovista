import type { RouteDefinition, RoutePoint, WorkoutDefinition } from '../types/ride';
import { haversineMeters } from '../utils/geo';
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
    title: 'Swiss Alps Scenic Cycling (4K)',
    videoId: 'ZrysTsGd6lM',
    note: 'Zermatt to the Matterhorn, Switzerland virtual ride.',
  },
  {
    title: 'Dolomites Climb POV',
    videoId: 'a8vp2fljpuo',
    note: 'Passo Fedaia 4K climb in the Italian Dolomites.',
  },
  {
    title: 'Japan Countryside Ride POV',
    videoId: 'AaQuKnZodis',
    note: 'Japanese countryside morning cycling ride in 4K.',
  },
];

import { ZONE_PRESETS } from '../services/powerZones';

export { ZONE_PRESETS };
