import type { RideSummary, RouteDefinition } from '../../types/ride';
import { escapeXml } from '../../utils/format';
import { clamp } from '../../utils/math';
import { normalizeRideExportInput } from './sampleNormalizer';

/**
 * Exports a completed ride to Strava/Garmin-compatible TCX v2 XML
 * with strict XSD Trackpoint_t element ordering including <Position> GPS data
 * and virtual trainer Creator/Author metadata.
 */
export function exportRideToTcx(summary: RideSummary, route?: RouteDefinition): string {
  const { samples, caloriesKcal } = normalizeRideExportInput(summary, route);

  const trackpoints = samples
    .map((s) => {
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
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase
  xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"
  xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Activities>
    <Activity Sport="Biking">
      <Id>${escapeXml(summary.startedAtIso)}</Id>
      <Lap StartTime="${escapeXml(summary.startedAtIso)}">
        <TotalTimeSeconds>${summary.durationSec.toFixed(1)}</TotalTimeSeconds>
        <DistanceMeters>${summary.distanceM.toFixed(1)}</DistanceMeters>
        <Calories>${caloriesKcal}</Calories>
        <Intensity>Active</Intensity>
        <TriggerMethod>Manual</TriggerMethod>
        <Track>
${trackpoints}
        </Track>
      </Lap>
      <Notes>${escapeXml(`VeloVista Virtual Ride on ${summary.routeName} — Avg ${summary.avgPowerW}W`)}</Notes>
      <Creator xsi:type="Device_t">
        <Name>VeloVista Virtual Trainer</Name>
        <UnitId>0</UnitId>
        <ProductID>0</ProductID>
        <Version>
          <VersionMajor>1</VersionMajor>
          <VersionMinor>0</VersionMinor>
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
        <VersionMinor>0</VersionMinor>
        <BuildMajor>0</BuildMajor>
        <BuildMinor>0</BuildMinor>
      </Version>
    </Build>
    <LangID>en</LangID>
    <PartNumber>000-00000-00</PartNumber>
  </Author>
</TrainingCenterDatabase>`;
}
