import type { RidePauseInterval, RideSummary, RouteDefinition } from '../../types/ride';
import { escapeXml } from '../../utils/format';
import { clamp } from '../../utils/math';
import { normalizeRideExportInput } from './sampleNormalizer';

type NormalizedSample = ReturnType<typeof normalizeRideExportInput>['samples'][number];

const PAUSE_GAP_MS = 15000;

function formatTrackpoint(s: NormalizedSample): string {
  const iso = new Date(s.timestampMs).toISOString();
  const speedMps = Math.max(0, s.speedKmh / 3.6).toFixed(2);
  const hrBlock =
    s.heartRateBpm !== null && s.heartRateBpm > 0
      ? `\n            <HeartRateBpm><Value>${Math.round(s.heartRateBpm)}</Value></HeartRateBpm>`
      : '';

  const cadence = clamp(Math.round(s.cadenceRpm), 0, 254);

  return `          <Trackpoint>
            <Time>${iso}</Time>
            <Position>
              <LatitudeDegrees>${s.lat.toFixed(6)}</LatitudeDegrees>
              <LongitudeDegrees>${s.lon.toFixed(6)}</LongitudeDegrees>
            </Position>
            <AltitudeMeters>${s.elevationM.toFixed(1)}</AltitudeMeters>
            <DistanceMeters>${s.distanceM.toFixed(1)}</DistanceMeters>${hrBlock}
            <Cadence>${cadence}</Cadence>
            <Extensions>
              <ns3:TPX>
                <ns3:Speed>${speedMps}</ns3:Speed>
                <ns3:Watts>${Math.round(s.powerW)}</ns3:Watts>
              </ns3:TPX>
            </Extensions>
          </Trackpoint>`;
}

function crossesPause(
  prevMs: number,
  currMs: number,
  pauses: RidePauseInterval[],
): boolean {
  if (currMs - prevMs > PAUSE_GAP_MS) return true;
  for (const p of pauses) {
    if (prevMs <= p.pausedAtMs && currMs >= p.resumedAtMs) return true;
  }
  return false;
}

function splitIntoTracks(
  samples: NormalizedSample[],
  pauses: RidePauseInterval[],
): NormalizedSample[][] {
  if (samples.length === 0) return [];
  const tracks: NormalizedSample[][] = [[samples[0]]];
  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1];
    const curr = samples[i];
    if (crossesPause(prev.timestampMs, curr.timestampMs, pauses)) {
      tracks.push([curr]);
    } else {
      tracks[tracks.length - 1].push(curr);
    }
  }
  return tracks;
}

function renderTracksXml(tracks: NormalizedSample[][]): string {
  return tracks
    .map(
      (track) => `        <Track>
${track.map(formatTrackpoint).join('\n')}
        </Track>`,
    )
    .join('\n');
}

/**
 * Exports a completed ride to Strava/Garmin-compatible TCX v2 XML
 * with strict XSD Trackpoint_t element ordering including <Position> GPS data,
 * multi-<Track> splits across pauses, multi-<Lap> support, and virtual trainer metadata.
 */
export function exportRideToTcx(summary: RideSummary, route?: RouteDefinition): string {
  const { samples, caloriesKcal } = normalizeRideExportInput(summary, route);
  const pauses = summary.pauses ?? [];
  const laps = summary.laps && summary.laps.length > 0 ? summary.laps : null;

  let lapsXml: string;
  if (laps) {
    lapsXml = laps
      .map((lap, idx) => {
        const isLast = idx === laps.length - 1;
        const lapSamples = samples.filter(
          (s) =>
            s.timestampMs >= lap.startTimestampMs &&
            (isLast ? s.timestampMs <= lap.endTimestampMs + 1000 : s.timestampMs < lap.endTimestampMs),
        );
        const tracks = splitIntoTracks(lapSamples, pauses);
        const lapDur = Math.max(0.1, lap.endElapsedSec - lap.startElapsedSec);
        const lapDist = Math.max(0, lap.endDistanceM - lap.startDistanceM);
        const lapCals = Math.max(0, Math.round(lap.kilojoules * 0.96));
        const startIso = new Date(lap.startTimestampMs).toISOString();
        const tracksBlock = tracks.length > 0 ? `\n${renderTracksXml(tracks)}` : '';
        return `      <Lap StartTime="${escapeXml(startIso)}">
        <TotalTimeSeconds>${lapDur.toFixed(1)}</TotalTimeSeconds>
        <DistanceMeters>${lapDist.toFixed(1)}</DistanceMeters>
        <Calories>${lapCals}</Calories>
        <Intensity>Active</Intensity>
        <TriggerMethod>Manual</TriggerMethod>${tracksBlock}
      </Lap>`;
      })
      .join('\n');
  } else {
    const tracks = splitIntoTracks(samples, pauses);
    lapsXml = `      <Lap StartTime="${escapeXml(summary.startedAtIso)}">
        <TotalTimeSeconds>${summary.durationSec.toFixed(1)}</TotalTimeSeconds>
        <DistanceMeters>${summary.distanceM.toFixed(1)}</DistanceMeters>
        <Calories>${caloriesKcal}</Calories>
        <Intensity>Active</Intensity>
        <TriggerMethod>Manual</TriggerMethod>
${renderTracksXml(tracks)}
      </Lap>`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase
  xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"
  xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Activities>
    <Activity Sport="Biking">
      <Id>${escapeXml(summary.startedAtIso)}</Id>
${lapsXml}
      <Notes>${escapeXml(`VeloVista Virtual Ride on ${summary.routeName} — Avg ${summary.avgPowerW}W`)}</Notes>
      <Creator xsi:type="Device_t">
        <Name>VeloVista Virtual Trainer</Name>
        <UnitId>0</UnitId>
        <ProductID>0</ProductID>
        <Version>
          <VersionMajor>1</VersionMajor>
          <VersionMinor>1</VersionMinor>
          <BuildMajor>0</BuildMajor>
          <BuildMinor>0</BuildMinor>
        </Version>
      </Creator>
    </Activity>
  </Activities>
  <Author xsi:type="Application_t">
    <Name>VeloVista Virtual Cycling</Name>
    <Build>
      <Version>
        <VersionMajor>1</VersionMajor>
        <VersionMinor>1</VersionMinor>
        <BuildMajor>0</BuildMajor>
        <BuildMinor>0</BuildMinor>
      </Version>
    </Build>
    <LangID>en</LangID>
    <PartNumber>000-00000-00</PartNumber>
  </Author>
</TrainingCenterDatabase>`;
}
