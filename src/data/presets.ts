import type { RouteDefinition, RoutePoint, WorkoutDefinition } from '../types/ride';

function buildRoutePoints(
  totalDistanceM: number,
  profileFn: (progress: number) => number,
  samples: number = 120,
): { points: RoutePoint[]; elevationGainM: number; maxGradePct: number } {
  const points: RoutePoint[] = [];
  let gain = 0;
  let maxGrade = 0;

  for (let i = 0; i <= samples; i++) {
    const p = i / samples;
    const distanceM = Math.round(p * totalDistanceM);
    const elevationM = Math.round(profileFn(p) * 10) / 10;

    let gradePct = 0;
    if (i > 0) {
      const prev = points[i - 1];
      const dDist = Math.max(1, distanceM - prev.distanceM);
      const dEle = elevationM - prev.elevationM;
      gradePct = Math.round((dEle / dDist) * 1000) / 10;
      if (dEle > 0) gain += dEle;
      if (gradePct > maxGrade) maxGrade = gradePct;
    }

    points.push({ distanceM, elevationM, gradePct });
  }

  return {
    points,
    elevationGainM: Math.round(gain),
    maxGradePct: Math.round(maxGrade * 10) / 10,
  };
}

const alpine = buildRoutePoints(12000, (p) => {
  // Valley warm-up, meadow rollers, long switchback KOM (0.42–0.72), sweeping descent
  if (p < 0.22) {
    return 1180 + p * 80 + Math.sin(p * Math.PI * 16) * 6;
  }
  if (p < 0.42) {
    const t = (p - 0.22) / 0.2;
    return 1198 + t * 52 + Math.sin(t * Math.PI * 4) * 12;
  }
  if (p < 0.72) {
    const t = (p - 0.42) / 0.3;
    return 1250 + Math.pow(t, 1.08) * 238 + Math.sin(t * Math.PI * 6) * 9;
  }
  const t = (p - 0.72) / 0.28;
  return 1488 - Math.sin(t * Math.PI * 0.5) * 245;
});

const coastal = buildRoutePoints(10000, (p) => {
  // Fast undulating ocean cliff rollers & punchy headland kicks
  const base = 34 + Math.sin(p * Math.PI * 2) * 18;
  const roller1 = Math.exp(-Math.pow((p - 0.26) / 0.08, 2)) * 46;
  const roller2 = Math.exp(-Math.pow((p - 0.58) / 0.1, 2)) * 68;
  const roller3 = Math.exp(-Math.pow((p - 0.84) / 0.07, 2)) * 38;
  return base + roller1 + roller2 + roller3;
});

const kyoto = buildRoutePoints(8500, (p) => {
  // Rhythmic temple climbs, bamboo ridge, lantern valley finish
  const base = 95;
  const climb1 = Math.exp(-Math.pow((p - 0.34) / 0.12, 2)) * 88;
  const climb2 = Math.exp(-Math.pow((p - 0.68) / 0.14, 2)) * 112;
  const ripples = Math.sin(p * Math.PI * 10) * 8;
  return base + climb1 + climb2 + ripples;
});

export const BUILT_IN_ROUTES: RouteDefinition[] = [
  {
    id: 'alpine-sunrise',
    name: 'Alpine Sunrise Pass',
    subtitle: 'Valley warm-up • Pine switchbacks • Sweeping summit descent',
    theme: 'alpine',
    distanceM: 12000,
    elevationGainM: alpine.elevationGainM,
    maxGradePct: alpine.maxGradePct,
    points: alpine.points,
    segments: [
      { id: 'alp-sprint-1', name: 'Meadow Sprint', type: 'sprint', startM: 1600, endM: 2200 },
      { id: 'alp-kom-1', name: 'Sunrise Switchbacks KOM', type: 'kom', startM: 5200, endM: 8300 },
      { id: 'alp-sprint-2', name: 'Valley Finish Sprint', type: 'sprint', startM: 10800, endM: 11500 },
    ],
  },
  {
    id: 'pacific-cliffs',
    name: 'Pacific Sunset Cliffs',
    subtitle: 'Fast oceanfront rollers • Headland sprints • Golden horizon',
    theme: 'coastal',
    distanceM: 10000,
    elevationGainM: coastal.elevationGainM,
    maxGradePct: coastal.maxGradePct,
    points: coastal.points,
    segments: [
      { id: 'pac-sprint-1', name: 'Boardwalk Dash', type: 'sprint', startM: 900, endM: 1500 },
      { id: 'pac-kom-1', name: 'Lighthouse Headland', type: 'kom', startM: 4900, endM: 6100 },
      { id: 'pac-sprint-2', name: 'Pier Finale', type: 'sprint', startM: 8900, endM: 9600 },
    ],
  },
  {
    id: 'kyoto-bamboo',
    name: 'Kyoto Bamboo Foothills',
    subtitle: 'Lantern flats • Rhythmic temple climbs • Misty cedar ridges',
    theme: 'kyoto',
    distanceM: 8500,
    elevationGainM: kyoto.elevationGainM,
    maxGradePct: kyoto.maxGradePct,
    points: kyoto.points,
    segments: [
      { id: 'kyo-kom-1', name: 'Shrine Gate Ascent', type: 'kom', startM: 2100, endM: 3200 },
      { id: 'kyo-sprint-1', name: 'Bamboo Avenue Sprint', type: 'sprint', startM: 4200, endM: 4800 },
      { id: 'kyo-kom-2', name: 'Cedar Ridge KOM', type: 'kom', startM: 5200, endM: 6200 },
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
  {
    id: 'micro-sprint',
    name: 'Micro-Sprint Arcade',
    description: 'Z2 sightseeing punctuated by punchy 30-second 135% FTP sprints.',
    totalSec: 900,
    blocks: [
      { label: 'Warm-Up', durationSec: 150, ftpFactor: 0.58 },
      { label: 'Cruise', durationSec: 120, ftpFactor: 0.7 },
      { label: 'SPRINT 1', durationSec: 30, ftpFactor: 1.35 },
      { label: 'Recovery', durationSec: 120, ftpFactor: 0.6 },
      { label: 'SPRINT 2', durationSec: 30, ftpFactor: 1.35 },
      { label: 'Recovery', durationSec: 120, ftpFactor: 0.6 },
      { label: 'SPRINT 3', durationSec: 30, ftpFactor: 1.38 },
      { label: 'Recovery', durationSec: 120, ftpFactor: 0.6 },
      { label: 'SPRINT 4', durationSec: 30, ftpFactor: 1.4 },
      { label: 'Cool-Down', durationSec: 150, ftpFactor: 0.5 },
    ],
  },
  {
    id: 'recovery-spin',
    name: 'Recovery Spin',
    description: 'Gentle 55% FTP spin to shake out tired legs while cruising.',
    totalSec: 900,
    blocks: [
      { label: 'Easy Start', durationSec: 180, ftpFactor: 0.5 },
      { label: 'Smooth Spin', durationSec: 540, ftpFactor: 0.55 },
      { label: 'Unwind', durationSec: 180, ftpFactor: 0.48 },
    ],
  },
];

export const YOUTUBE_POV_PRESETS = [
  {
    title: 'Swiss Alps Scenic Cycling (4K)',
    videoId: '6g1N9M6g2wU',
    note: 'Substitute any public cycling POV URL below if embed is restricted.',
  },
  {
    title: 'Dolomites Climb POV',
    videoId: 'l4p1Y5A_3z0',
    note: 'Pairs nicely with Alpine Sunrise Pass elevation profile.',
  },
  {
    title: 'Japan Countryside Ride POV',
    videoId: 'c1h0s5_kQ8E',
    note: 'Pairs nicely with Kyoto Bamboo Foothills profile.',
  },
];

export const ZONE_PRESETS = [
  { key: '1', label: 'Z1', name: 'Recovery', ftpFactor: 0.55, color: '#94a3b8' },
  { key: '2', label: 'Z2', name: 'Endurance', ftpFactor: 0.7, color: '#3b82f6' },
  { key: '3', label: 'Z3', name: 'Tempo', ftpFactor: 0.85, color: '#10b981' },
  { key: '4', label: 'Z4', name: 'Threshold', ftpFactor: 1.0, color: '#f59e0b' },
  { key: '5', label: 'Z5', name: 'VO2 Max', ftpFactor: 1.15, color: '#f97316' },
];
