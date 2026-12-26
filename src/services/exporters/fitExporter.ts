import type { RideLap, RideSummary, RouteDefinition } from '../../types/ride';
import { degToSemicircles } from '../../utils/geo';
import { clamp } from '../../utils/math';
import { normalizeRideExportInput } from './sampleNormalizer';

export { degToSemicircles };

const FIT_EPOCH_MS = Date.UTC(1989, 11, 31, 0, 0, 0); // 631065600000

const CRC_TABLE = new Uint16Array([
  0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401,
  0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400,
]);

/**
 * Exact Garmin FIT SDK nibble-by-nibble CRC-16 checksum (polynomial 0xCC01).
 */
export function fitCrc16(
  bytes: Uint8Array,
  start: number = 0,
  end: number = bytes.length,
): number {
  let crc = 0;
  for (let i = start; i < end; i++) {
    const byte = bytes[i];
    let tmp = CRC_TABLE[crc & 0x0f];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ CRC_TABLE[byte & 0x0f];

    tmp = CRC_TABLE[crc & 0x0f];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ CRC_TABLE[(byte >> 4) & 0x0f];
  }
  return crc & 0xffff;
}

// FIT Base Types
const FIT_ENUM = 0x00;
const FIT_UINT8 = 0x02;
const FIT_SINT32 = 0x85;
const FIT_UINT16 = 0x84;
const FIT_UINT32 = 0x86;
const FIT_UINT32Z = 0x8c;

interface FitFieldDef {
  num: number;
  size: number;
  baseType: number;
}

class FitWriter {
  private buf: number[] = [];

  pushUint8(v: number) {
    this.buf.push(v & 0xff);
  }

  pushUint16LE(v: number) {
    const n = Math.round(v) & 0xffff;
    this.buf.push(n & 0xff, (n >> 8) & 0xff);
  }

  pushUint32LE(v: number) {
    const n = Math.round(v) >>> 0;
    this.buf.push(n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff);
  }

  pushSint32LE(v: number) {
    const n = Math.round(v) | 0;
    this.buf.push(n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff);
  }

  writeDefinition(localMesgNum: number, globalMesgNum: number, fields: FitFieldDef[]) {
    this.pushUint8(0x40 | (localMesgNum & 0x0f)); // Definition message header
    this.pushUint8(0x00); // Reserved
    this.pushUint8(0x00); // Architecture: 0 = little-endian
    this.pushUint16LE(globalMesgNum);
    this.pushUint8(fields.length);
    for (const f of fields) {
      this.pushUint8(f.num);
      this.pushUint8(f.size);
      this.pushUint8(f.baseType);
    }
  }

  writeDataHeader(localMesgNum: number) {
    this.pushUint8(localMesgNum & 0x0f);
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.buf);
  }
}

function toFitTimestamp(ms: number): number {
  return Math.max(0, Math.round((ms - FIT_EPOCH_MS) / 1000)) >>> 0;
}

/**
 * Exports a ride as a valid Garmin/Strava binary .FIT file with:
 *   - sport = 2 (cycling)
 *   - sub_sport = 58 (virtual_activity)
 *   - device_info (mesg_num = 23)
 *   - pause/resume timer events with accurate total_elapsed_time vs total_timer_time
 *   - multi-lap messages (mesg_num = 19) for intervals/segments/manual laps
 *   - full GPS position_lat/position_long, altitude, distance, speed, watts, cadence, HR
 */
export function exportRideToFit(summary: RideSummary, route?: RouteDefinition): Uint8Array {
  const { startMs, samples, caloriesKcal } = normalizeRideExportInput(summary, route);
  const startTs = toFitTimestamp(samples[0].timestampMs || startMs);
  const w = new FitWriter();

  // 1. file_id (mesg_num = 0, local = 0)
  w.writeDefinition(0, 0, [
    { num: 3, size: 4, baseType: FIT_UINT32Z }, // serial_number
    { num: 4, size: 4, baseType: FIT_UINT32 }, // time_created
    { num: 1, size: 2, baseType: FIT_UINT16 }, // manufacturer (255 = development)
    { num: 2, size: 2, baseType: FIT_UINT16 }, // product
    { num: 0, size: 1, baseType: FIT_ENUM }, // type (4 = activity)
  ]);
  w.writeDataHeader(0);
  w.pushUint32LE(1); // serial_number
  w.pushUint32LE(startTs);
  w.pushUint16LE(255); // development manufacturer
  w.pushUint16LE(1); // VeloVista product ID
  w.pushUint8(4); // activity

  // 1b. device_info (mesg_num = 23, local = 6)
  w.writeDefinition(6, 23, [
    { num: 253, size: 4, baseType: FIT_UINT32 }, // timestamp
    { num: 3, size: 4, baseType: FIT_UINT32Z }, // serial_number
    { num: 2, size: 2, baseType: FIT_UINT16 }, // manufacturer (255 = development)
    { num: 4, size: 2, baseType: FIT_UINT16 }, // product
    { num: 5, size: 2, baseType: FIT_UINT16 }, // software_version (110 = 1.10)
    { num: 0, size: 1, baseType: FIT_UINT8 }, // device_index (0 = creator)
    { num: 25, size: 1, baseType: FIT_ENUM }, // source_type (5 = local)
  ]);
  w.writeDataHeader(6);
  w.pushUint32LE(startTs);
  w.pushUint32LE(1);
  w.pushUint16LE(255);
  w.pushUint16LE(1);
  w.pushUint16LE(110);
  w.pushUint8(0);
  w.pushUint8(5);

  // 2. event (mesg_num = 21, local = 1): timer start
  w.writeDefinition(1, 21, [
    { num: 253, size: 4, baseType: FIT_UINT32 }, // timestamp
    { num: 0, size: 1, baseType: FIT_ENUM }, // event (0 = timer)
    { num: 1, size: 1, baseType: FIT_ENUM }, // event_type (0 = start, 4 = stop_all)
  ]);
  w.writeDataHeader(1);
  w.pushUint32LE(startTs);
  w.pushUint8(0);
  w.pushUint8(0);

  // 3. record (mesg_num = 20, local = 2): 1Hz GPS + Power + HR + Cadence stream
  w.writeDefinition(2, 20, [
    { num: 253, size: 4, baseType: FIT_UINT32 }, // timestamp
    { num: 0, size: 4, baseType: FIT_SINT32 }, // position_lat (semicircles)
    { num: 1, size: 4, baseType: FIT_SINT32 }, // position_long (semicircles)
    { num: 5, size: 4, baseType: FIT_UINT32 }, // distance (m * 100)
    { num: 2, size: 2, baseType: FIT_UINT16 }, // altitude ((m + 500) * 5)
    { num: 6, size: 2, baseType: FIT_UINT16 }, // speed (m/s * 1000)
    { num: 7, size: 2, baseType: FIT_UINT16 }, // power (W)
    { num: 3, size: 1, baseType: FIT_UINT8 }, // heart_rate (bpm, 0xFF invalid)
    { num: 4, size: 1, baseType: FIT_UINT8 }, // cadence (rpm)
  ]);

  const sortedPauses = [...(summary.pauses ?? [])]
    .filter((p) => p.resumedAtMs > p.pausedAtMs)
    .sort((a, b) => a.pausedAtMs - b.pausedAtMs);
  let pauseCursor = 0;

  let lastTs = startTs - 1;
  const emitPauseEventsUpTo = (upToTs: number) => {
    while (pauseCursor < sortedPauses.length) {
      const pause = sortedPauses[pauseCursor];
      const pauseTs = toFitTimestamp(pause.pausedAtMs);
      if (pauseTs > upToTs) break;
      const resumeTs = Math.max(pauseTs + 1, toFitTimestamp(pause.resumedAtMs));
      const clampedPauseTs = Math.max(lastTs + 1, pauseTs);
      const clampedResumeTs = Math.max(clampedPauseTs + 1, resumeTs);
      // timer stop_all
      w.writeDataHeader(1);
      w.pushUint32LE(clampedPauseTs);
      w.pushUint8(0);
      w.pushUint8(4);
      // timer start
      w.writeDataHeader(1);
      w.pushUint32LE(clampedResumeTs);
      w.pushUint8(0);
      w.pushUint8(0);
      lastTs = clampedResumeTs;
      pauseCursor += 1;
    }
  };

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const rawTs = toFitTimestamp(s.timestampMs);
    if (i > 0) {
      emitPauseEventsUpTo(rawTs);
    }
    const ts = i === 0 ? rawTs : Math.max(lastTs + 1, rawTs);
    lastTs = ts;

    const distanceCm = clamp(Math.round(s.distanceM * 100), 0, 0xfffffffe);
    const altRaw = clamp(Math.round((s.elevationM + 500) * 5), 0, 65534);
    const speedRaw = clamp(Math.round((s.speedKmh / 3.6) * 1000), 0, 65534);
    const powerRaw = clamp(Math.round(s.powerW), 0, 65534);
    const hrRaw =
      s.heartRateBpm !== null && s.heartRateBpm > 0
        ? clamp(Math.round(s.heartRateBpm), 1, 254)
        : 0xff;
    const cadRaw = clamp(Math.round(s.cadenceRpm), 0, 254);

    w.writeDataHeader(2);
    w.pushUint32LE(ts);
    w.pushSint32LE(degToSemicircles(s.lat));
    w.pushSint32LE(degToSemicircles(s.lon));
    w.pushUint32LE(distanceCm);
    w.pushUint16LE(altRaw);
    w.pushUint16LE(speedRaw);
    w.pushUint16LE(powerRaw);
    w.pushUint8(hrRaw);
    w.pushUint8(cadRaw);
  }

  // Emit any trailing pause intervals before session stop
  emitPauseEventsUpTo(Number.MAX_SAFE_INTEGER);

  const summaryEndTs = summary.endedAtIso ? toFitTimestamp(Date.parse(summary.endedAtIso)) : startTs;
  const durationMs = Math.max(1000, Math.round(summary.durationSec * 1000));
  const endTs = Math.max(lastTs, summaryEndTs, startTs + Math.round(summary.durationSec));
  const elapsedMs = Math.max(durationMs, (endTs - startTs) * 1000);
  const totalDistCm = clamp(Math.round(summary.distanceM * 100), 0, 0xfffffffe);
  const calories = clamp(caloriesKcal, 0, 65534);
  const avgPower = clamp(Math.round(summary.avgPowerW), 0, 65534);
  const maxPower = clamp(Math.round(summary.maxPowerW), 0, 65534);
  const avgHr =
    summary.avgHeartRateBpm !== null && summary.avgHeartRateBpm > 0
      ? clamp(Math.round(summary.avgHeartRateBpm), 1, 254)
      : 0xff;
  const avgCad = clamp(Math.round(summary.avgCadenceRpm), 0, 254);

  // 4. event: timer stop_all
  w.writeDataHeader(1);
  w.pushUint32LE(endTs);
  w.pushUint8(0);
  w.pushUint8(4); // stop_all

  // 5. lap (mesg_num = 19, local = 3) — sport=2 (cycling), sub_sport=58 (virtual_activity)
  w.writeDefinition(3, 19, [
    { num: 253, size: 4, baseType: FIT_UINT32 }, // timestamp
    { num: 2, size: 4, baseType: FIT_UINT32 }, // start_time
    { num: 7, size: 4, baseType: FIT_UINT32 }, // total_elapsed_time (ms)
    { num: 8, size: 4, baseType: FIT_UINT32 }, // total_timer_time (ms)
    { num: 9, size: 4, baseType: FIT_UINT32 }, // total_distance (cm)
    { num: 11, size: 2, baseType: FIT_UINT16 }, // total_calories
    { num: 19, size: 2, baseType: FIT_UINT16 }, // avg_power
    { num: 20, size: 2, baseType: FIT_UINT16 }, // max_power
    { num: 0, size: 1, baseType: FIT_ENUM }, // event (9 = lap)
    { num: 1, size: 1, baseType: FIT_ENUM }, // event_type (1 = stop)
    { num: 25, size: 1, baseType: FIT_ENUM }, // sport (2 = cycling)
    { num: 39, size: 1, baseType: FIT_ENUM }, // sub_sport (58 = virtual_activity)
    { num: 15, size: 1, baseType: FIT_UINT8 }, // avg_heart_rate
    { num: 17, size: 1, baseType: FIT_UINT8 }, // avg_cadence
  ]);

  const lapsToWrite: RideLap[] =
    summary.laps && summary.laps.length > 0 ? summary.laps : [];

  if (lapsToWrite.length > 0) {
    for (const lap of lapsToWrite) {
      const lapStartTs = toFitTimestamp(lap.startTimestampMs);
      const lapEndTs = Math.max(lapStartTs + 1, toFitTimestamp(lap.endTimestampMs));
      const lapTimerMs = Math.max(1000, Math.round((lap.endElapsedSec - lap.startElapsedSec) * 1000));
      const lapElapsedMs = Math.max(lapTimerMs, (lapEndTs - lapStartTs) * 1000);
      const lapDistCm = clamp(Math.round(Math.max(0, lap.endDistanceM - lap.startDistanceM) * 100), 0, 0xfffffffe);
      const lapCals = clamp(Math.round(lap.kilojoules * 0.96), 0, 65534);
      const lapAvgHr =
        lap.avgHeartRateBpm !== null && lap.avgHeartRateBpm > 0
          ? clamp(Math.round(lap.avgHeartRateBpm), 1, 254)
          : 0xff;
      w.writeDataHeader(3);
      w.pushUint32LE(lapEndTs);
      w.pushUint32LE(lapStartTs);
      w.pushUint32LE(lapElapsedMs);
      w.pushUint32LE(lapTimerMs);
      w.pushUint32LE(lapDistCm);
      w.pushUint16LE(lapCals);
      w.pushUint16LE(clamp(Math.round(lap.avgPowerW), 0, 65534));
      w.pushUint16LE(clamp(Math.round(lap.maxPowerW), 0, 65534));
      w.pushUint8(9);
      w.pushUint8(1);
      w.pushUint8(2); // cycling
      w.pushUint8(58); // virtual_activity
      w.pushUint8(lapAvgHr);
      w.pushUint8(clamp(Math.round(lap.avgCadenceRpm), 0, 254));
    }
  } else {
    w.writeDataHeader(3);
    w.pushUint32LE(endTs);
    w.pushUint32LE(startTs);
    w.pushUint32LE(elapsedMs);
    w.pushUint32LE(durationMs);
    w.pushUint32LE(totalDistCm);
    w.pushUint16LE(calories);
    w.pushUint16LE(avgPower);
    w.pushUint16LE(maxPower);
    w.pushUint8(9);
    w.pushUint8(1);
    w.pushUint8(2); // cycling
    w.pushUint8(58); // virtual_activity
    w.pushUint8(avgHr);
    w.pushUint8(avgCad);
  }

  const numLaps = lapsToWrite.length > 0 ? lapsToWrite.length : 1;

  // 6. session (mesg_num = 18, local = 4) — sport=2 (cycling), sub_sport=58 (virtual_activity)
  w.writeDefinition(4, 18, [
    { num: 253, size: 4, baseType: FIT_UINT32 }, // timestamp
    { num: 2, size: 4, baseType: FIT_UINT32 }, // start_time
    { num: 7, size: 4, baseType: FIT_UINT32 }, // total_elapsed_time (ms)
    { num: 8, size: 4, baseType: FIT_UINT32 }, // total_timer_time (ms)
    { num: 9, size: 4, baseType: FIT_UINT32 }, // total_distance (cm)
    { num: 11, size: 2, baseType: FIT_UINT16 }, // total_calories
    { num: 20, size: 2, baseType: FIT_UINT16 }, // avg_power
    { num: 21, size: 2, baseType: FIT_UINT16 }, // max_power
    { num: 25, size: 2, baseType: FIT_UINT16 }, // first_lap_index
    { num: 26, size: 2, baseType: FIT_UINT16 }, // num_laps
    { num: 0, size: 1, baseType: FIT_ENUM }, // event (8 = session)
    { num: 1, size: 1, baseType: FIT_ENUM }, // event_type (1 = stop)
    { num: 5, size: 1, baseType: FIT_ENUM }, // sport (2 = cycling)
    { num: 6, size: 1, baseType: FIT_ENUM }, // sub_sport (58 = virtual_activity)
    { num: 16, size: 1, baseType: FIT_UINT8 }, // avg_heart_rate
    { num: 18, size: 1, baseType: FIT_UINT8 }, // avg_cadence
  ]);
  w.writeDataHeader(4);
  w.pushUint32LE(endTs);
  w.pushUint32LE(startTs);
  w.pushUint32LE(elapsedMs);
  w.pushUint32LE(durationMs);
  w.pushUint32LE(totalDistCm);
  w.pushUint16LE(calories);
  w.pushUint16LE(avgPower);
  w.pushUint16LE(maxPower);
  w.pushUint16LE(0); // first_lap_index
  w.pushUint16LE(numLaps);
  w.pushUint8(8);
  w.pushUint8(1);
  w.pushUint8(2); // cycling
  w.pushUint8(58); // virtual_activity
  w.pushUint8(avgHr);
  w.pushUint8(avgCad);

  // 7. activity (mesg_num = 34, local = 5)
  w.writeDefinition(5, 34, [
    { num: 253, size: 4, baseType: FIT_UINT32 }, // timestamp
    { num: 0, size: 4, baseType: FIT_UINT32 }, // total_timer_time (ms)
    { num: 1, size: 2, baseType: FIT_UINT16 }, // num_sessions
    { num: 2, size: 1, baseType: FIT_ENUM }, // type (0 = manual)
    { num: 3, size: 1, baseType: FIT_ENUM }, // event (26 = activity)
    { num: 4, size: 1, baseType: FIT_ENUM }, // event_type (1 = stop)
  ]);
  w.writeDataHeader(5);
  w.pushUint32LE(endTs);
  w.pushUint32LE(durationMs);
  w.pushUint16LE(1);
  w.pushUint8(0);
  w.pushUint8(26);
  w.pushUint8(1);

  const dataBytes = w.toUint8Array();
  const dataSize = dataBytes.length;

  // Build 14-byte FIT header + data + 2-byte trailing CRC
  const out = new Uint8Array(14 + dataSize + 2);
  const hv = new DataView(out.buffer);
  hv.setUint8(0, 14); // header size
  hv.setUint8(1, 0x20); // protocol version 2.0
  hv.setUint16(2, 2195, true); // profile version 21.95
  hv.setUint32(4, dataSize, true);
  // ".FIT" ASCII signature
  out[8] = 0x2e;
  out[9] = 0x46;
  out[10] = 0x49;
  out[11] = 0x54;
  hv.setUint16(12, fitCrc16(out, 0, 12), true);

  out.set(dataBytes, 14);
  hv.setUint16(14 + dataSize, fitCrc16(out, 0, 14 + dataSize), true);

  return out;
}
