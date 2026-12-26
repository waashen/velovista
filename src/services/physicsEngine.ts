import type { RideSample, RideSummary, RouteDefinition, RoutePoint } from '../types/ride';
import { clamp } from './ftmsProtocol';

export const GRAVITY = 9.8067;
export const AIR_DENSITY = 1.225;
export const DEFAULT_CDA = 0.32;
export const DEFAULT_CRR = 0.004;
export const DRIVETRAIN_EFFICIENCY = 0.97;

export interface BikePhysicsState {
  speedMps: number;
}

export interface BikePhysicsInput {
  powerW: number;
  cadenceRpm: number;
  gradePct: number;
  riderWeightKg?: number;
  bikeWeightKg?: number;
  draftingBonus?: boolean;
}

export interface BikePhysicsOutput {
  speedMps: number;
  speedKmh: number;
}

/**
 * Advances bike velocity using longitudinal cycling forces:
 * gravity, rolling resistance, aerodynamic drag, and drivetrain power.
 * Smoothly coasts down to 0 when pedals stop.
 */
export function stepBikePhysics(
  state: BikePhysicsState,
  input: BikePhysicsInput,
  dtSec: number,
): BikePhysicsOutput {
  const dt = clamp(dtSec, 0.001, 0.5);
  const riderMass = input.riderWeightKg ?? 75;
  const bikeMass = input.bikeWeightKg ?? 9;
  const totalMass = riderMass + bikeMass;
  const grade = clamp(input.gradePct, -15, 25) / 100;
  const theta = Math.atan(grade);

  const v = Math.max(0, state.speedMps);

  // Coast-down deceleration when stopped pedaling
  if (input.powerW < 5 && input.cadenceRpm < 10) {
    const coasted = Math.max(0, v - 1.8 * dt);
    return {
      speedMps: coasted,
      speedKmh: coasted * 3.6,
    };
  }

  const cda = input.draftingBonus ? DEFAULT_CDA * 0.72 : DEFAULT_CDA;
  const fGravity = totalMass * GRAVITY * Math.sin(theta);
  const fRolling = totalMass * GRAVITY * Math.cos(theta) * DEFAULT_CRR;
  const fAero = 0.5 * AIR_DENSITY * cda * v * v;
  const fDrive = (DRIVETRAIN_EFFICIENCY * Math.max(0, input.powerW)) / Math.max(v, 1.5);

  const fNet = fDrive - fGravity - fRolling - fAero;
  const accel = fNet / totalMass;

  const nextV = clamp(v + accel * dt, 0, 22.5); // max ~81 km/h
  return {
    speedMps: nextV,
    speedKmh: nextV * 3.6,
  };
}

/**
 * Solves steady-state road speed (km/h) at baseWatts for the current slope
 * so video playback feels natural on climbs and descents.
 */
export function computeReferenceSpeedKmh(
  gradePct: number,
  baseWatts: number = 190,
  riderWeightKg: number = 75,
  bikeWeightKg: number = 9,
): number {
  const mass = riderWeightKg + bikeWeightKg;
  const theta = Math.atan(clamp(gradePct, -15, 25) / 100);
  const fGravity = mass * GRAVITY * Math.sin(theta);
  const fRolling = mass * GRAVITY * Math.cos(theta) * DEFAULT_CRR;

  // Binary search steady-state velocity in [0.5, 25] m/s
  let lo = 0.5;
  let hi = 25;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) * 0.5;
    const fDrive = (DRIVETRAIN_EFFICIENCY * Math.max(50, baseWatts)) / mid;
    const fResist = fGravity + fRolling + 0.5 * AIR_DENSITY * DEFAULT_CDA * mid * mid;
    if (fDrive > fResist) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const steadyKmh = ((lo + hi) * 0.5) * 3.6;
  return Math.round(clamp(steadyKmh, 10, 55) * 10) / 10;
}

/**
 * Maps rider speed vs reference speed to video playbackRate with pause hysteresis.
 */
export function computeTargetPlaybackRate(
  riderSpeedKmh: number,
  refSpeedKmh: number,
  wasPaused: boolean = false,
): number {
  const pauseThreshold = wasPaused ? 2.0 : 1.5;
  if (riderSpeedKmh < pauseThreshold) {
    return 0;
  }
  const safeRef = Math.max(8, refSpeedKmh);
  return Math.round(clamp(riderSpeedKmh / safeRef, 0.2, 2.5) * 100) / 100;
}

/**
 * Quantizes playback rate to standard YouTube IFrame API supported values.
 */
export function quantizeYouTubeRate(rate: number): number {
  const rates = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  let best = 1;
  let minDiff = Infinity;
  for (const r of rates) {
    const d = Math.abs(r - rate);
    if (d < minDiff) {
      minDiff = d;
      best = r;
    }
  }
  return best;
}

/**
 * Interpolates route elevation and slope grade at any distanceM along the route.
 */
export function sampleRouteAtDistance(
  route: RouteDefinition,
  distanceM: number,
): { elevationM: number; gradePct: number; progress: number } {
  const points = route.points;
  if (points.length === 0) {
    return { elevationM: 0, gradePct: 0, progress: 0 };
  }
  const wrappedDist =
    route.distanceM > 0 ? ((distanceM % route.distanceM) + route.distanceM) % route.distanceM : 0;
  const progress = route.distanceM > 0 ? wrappedDist / route.distanceM : 0;

  if (wrappedDist <= points[0].distanceM) {
    return { elevationM: points[0].elevationM, gradePct: points[0].gradePct, progress };
  }

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    if (wrappedDist <= curr.distanceM) {
      const span = Math.max(1, curr.distanceM - prev.distanceM);
      const t = (wrappedDist - prev.distanceM) / span;
      return {
        elevationM: prev.elevationM + (curr.elevationM - prev.elevationM) * t,
        gradePct: prev.gradePct + (curr.gradePct - prev.gradePct) * t,
        progress,
      };
    }
  }

  const last = points[points.length - 1];
  return { elevationM: last.elevationM, gradePct: last.gradePct, progress };
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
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
    });
  }

  const totalDist = Math.max(100, points[points.length - 1].distanceM);
  const cleanName = fileName.replace(/\.gpx$/i, '').replace(/[_-]+/g, ' ').trim() || 'Custom GPX Route';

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
      { id: `gpx-sp-${Date.now()}`, name: 'Mid-Route Sprint', type: 'sprint', startM: sprintStart, endM: sprintEnd },
      { id: `gpx-kom-${Date.now()}`, name: 'Peak Challenge', type: 'kom', startM: komStart, endM: komEnd },
    ],
  };
}

/**
 * Exports a completed ride to Strava/Garmin-compatible TCX v2 XML.
 */
export function exportRideToTcx(samples: RideSample[], summary: RideSummary): string {
  const escapeXml = (str: string) =>
    str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const safeSamples =
    samples.length > 0
      ? samples
      : [
          {
            timestampMs: new Date(summary.startedAtIso).getTime(),
            elapsedSec: 0,
            distanceM: 0,
            elevationM: 0,
            speedKmh: 0,
            powerW: summary.avgPowerW,
            cadenceRpm: summary.avgCadenceRpm,
            heartRateBpm: summary.avgHeartRateBpm,
          },
        ];

  const trackpoints = safeSamples
    .map((s) => {
      const iso = new Date(s.timestampMs).toISOString();
      const speedMps = Math.max(0, s.speedKmh / 3.6).toFixed(2);
      const hrBlock =
        s.heartRateBpm !== null && s.heartRateBpm > 0
          ? `\n            <HeartRateBpm><Value>${Math.round(s.heartRateBpm)}</Value></HeartRateBpm>`
          : '';
      return `          <Trackpoint>
            <Time>${iso}</Time>
            <AltitudeMeters>${s.elevationM.toFixed(1)}</AltitudeMeters>
            <DistanceMeters>${s.distanceM.toFixed(1)}</DistanceMeters>${hrBlock}
            <Cadence>${Math.round(s.cadenceRpm)}</Cadence>
            <Extensions>
              <ns3:TPX>
                <ns3:Speed>${speedMps}</ns3:Speed>
                <ns3:Watts>${Math.round(s.powerW)}</ns3:Watts>
              </ns3:TPX>
            </Extensions>
          </Trackpoint>`;
    })
    .join('\n');

  const calories = Math.round(summary.kilojoules * 0.96);

  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase
  xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"
  xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
  <Activities>
    <Activity Sport="Biking">
      <Id>${escapeXml(summary.startedAtIso)}</Id>
      <Lap StartTime="${escapeXml(summary.startedAtIso)}">
        <TotalTimeSeconds>${summary.durationSec.toFixed(1)}</TotalTimeSeconds>
        <DistanceMeters>${summary.distanceM.toFixed(1)}</DistanceMeters>
        <Calories>${calories}</Calories>
        <Intensity>Active</Intensity>
        <TriggerMethod>Manual</TriggerMethod>
        <Track>
${trackpoints}
        </Track>
      </Lap>
      <Notes>${escapeXml(`VeloVista ride on ${summary.routeName} — Avg ${summary.avgPowerW}W`)}</Notes>
    </Activity>
  </Activities>
</TrainingCenterDatabase>`;
}

/**
 * Extracts YouTube 11-character video ID from standard watch, short, or embed URLs.
 */
export function extractYouTubeVideoId(urlOrId: string): string | null {
  const trimmed = urlOrId.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  const patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const m = re.exec(trimmed);
    if (m) return m[1];
  }
  return null;
}

export function getPowerZone(powerW: number, ftpW: number): {
  zone: number;
  label: string;
  color: string;
} {
  const ratio = ftpW > 0 ? powerW / ftpW : 0;
  if (ratio < 0.56) return { zone: 1, label: 'Z1 Recovery', color: '#94a3b8' };
  if (ratio < 0.76) return { zone: 2, label: 'Z2 Endurance', color: '#3b82f6' };
  if (ratio < 0.91) return { zone: 3, label: 'Z3 Tempo', color: '#10b981' };
  if (ratio < 1.06) return { zone: 4, label: 'Z4 Threshold', color: '#f59e0b' };
  if (ratio < 1.21) return { zone: 5, label: 'Z5 VO2 Max', color: '#f97316' };
  return { zone: 6, label: 'Z6 Anaerobic', color: '#ef4444' };
}
