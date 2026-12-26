import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_EXPORTERS,
  degToSemicircles,
  exportRideToFit,
  exportRideToTcx,
  fitCrc16,
} from '../services/exporters';

describe('Activity exporters (.TCX & .FIT VirtualRide)', () => {
  it('registers primary .FIT and secondary .TCX exporters', () => {
    expect(ACTIVITY_EXPORTERS.length).toBe(2);
    expect(ACTIVITY_EXPORTERS[0].id).toBe('fit');
    expect(ACTIVITY_EXPORTERS[0].primary).toBe(true);
    expect(ACTIVITY_EXPORTERS[1].id).toBe('tcx');
  });

  it('exports valid TCX XML with watts and HR extensions in strict Garmin XSD order', () => {
    const xml = exportRideToTcx({
      id: 'r1',
      routeId: 'alpine-sunrise',
      routeName: 'Alpine Sunrise Pass',
      startedAtIso: '2026-12-25T20:00:00.000Z',
      endedAtIso: '2026-12-25T20:00:10.000Z',
      durationSec: 10,
      distanceM: 120,
      elevationGainM: 5,
      avgPowerW: 210,
      maxPowerW: 210,
      avgSpeedKmh: 30.6,
      avgCadenceRpm: 88,
      avgHeartRateBpm: 146,
      kilojoules: 2.1,
      xpEarned: 30,
      segmentsCompleted: 0,
      samples: [
        {
          timestampMs: 1700000000000,
          elapsedSec: 10,
          distanceM: 120,
          elevationM: 1205,
          speedKmh: 30.6,
          powerW: 210,
          cadenceRpm: 88,
          heartRateBpm: 146,
        },
      ],
    });
    expect(xml).toContain('<TrainingCenterDatabase');
    expect(xml).toContain('<Position>');
    expect(xml).toContain('<LatitudeDegrees>');
    expect(xml).toContain('<LongitudeDegrees>');
    expect(xml).toContain('<ns3:Watts>210</ns3:Watts>');
    expect(xml).toContain('<HeartRateBpm><Value>146</Value></HeartRateBpm>');

    const timeIdx = xml.indexOf('<Time>');
    const posIdx = xml.indexOf('<Position>');
    const altIdx = xml.indexOf('<AltitudeMeters>');
    expect(timeIdx).toBeGreaterThan(-1);
    expect(posIdx).toBeGreaterThan(timeIdx);
    expect(altIdx).toBeGreaterThan(posIdx);

    const notesIdx = xml.indexOf('<Notes>');
    const creatorIdx = xml.indexOf('<Creator xsi:type="Device_t">');
    const authorIdx = xml.indexOf('<Author xsi:type="Application_t">');
    expect(creatorIdx).toBeGreaterThan(notesIdx);
    expect(authorIdx).toBeGreaterThan(creatorIdx);
  });

  it('exports a valid binary .FIT VirtualRide file with exact CRC-16, GPS, power, and sub_sport=58', () => {
    const samples = [
      {
        timestampMs: 1735160000000,
        elapsedSec: 0,
        distanceM: 0,
        elevationM: 1180,
        speedKmh: 28.8,
        powerW: 195,
        cadenceRpm: 88,
        heartRateBpm: 142,
        lat: 46.5615,
        lon: 8.3375,
      },
      {
        timestampMs: 1735160001000,
        elapsedSec: 1,
        distanceM: 8,
        elevationM: 1180.5,
        speedKmh: 29.5,
        powerW: 215,
        cadenceRpm: 90,
        heartRateBpm: 145,
        lat: 46.56157,
        lon: 8.33758,
      },
    ];
    const summary = {
      id: 'fit-test',
      routeId: 'alpine-sunrise',
      routeName: 'Alpine Sunrise Pass',
      startedAtIso: new Date(1735160000000).toISOString(),
      endedAtIso: new Date(1735160002000).toISOString(),
      durationSec: 2,
      distanceM: 8,
      elevationGainM: 0.5,
      avgPowerW: 205,
      maxPowerW: 215,
      avgSpeedKmh: 29.1,
      avgCadenceRpm: 89,
      avgHeartRateBpm: 143,
      kilojoules: 0.4,
      xpEarned: 10,
      segmentsCompleted: 0,
      samples,
    };

    const fit = exportRideToFit(summary);
    const dv = new DataView(fit.buffer);

    expect(dv.getUint8(0)).toBe(14);
    expect(String.fromCharCode(fit[8], fit[9], fit[10], fit[11])).toBe('.FIT');
    expect(dv.getUint32(4, true)).toBe(fit.length - 16);
    expect(fitCrc16(fit, 0, 14)).toBe(0);
    expect(fitCrc16(fit, 0, fit.length)).toBe(0);

    const defs = new Map<
      number,
      { globalNum: number; fields: Array<{ num: number; size: number }> }
    >();
    let off = 14;
    const endData = fit.length - 2;
    let foundRecord = false;
    let foundLapVirtual = false;
    let foundSessionVirtual = false;

    while (off < endData) {
      const hdr = fit[off++];
      const localNum = hdr & 0x0f;
      if ((hdr & 0x40) !== 0) {
        off += 2;
        const globalNum = dv.getUint16(off, true);
        off += 2;
        const count = fit[off++];
        const fields: Array<{ num: number; size: number }> = [];
        for (let i = 0; i < count; i++) {
          fields.push({ num: fit[off], size: fit[off + 1] });
          off += 3;
        }
        defs.set(localNum, { globalNum, fields });
      } else {
        const def = defs.get(localNum)!;
        const vals = new Map<number, number>();
        for (const f of def.fields) {
          if (f.size === 1) vals.set(f.num, dv.getUint8(off));
          else if (f.size === 2) vals.set(f.num, dv.getUint16(off, true));
          else if (f.size === 4) {
            vals.set(
              f.num,
              f.num === 0 || f.num === 1 ? dv.getInt32(off, true) : dv.getUint32(off, true),
            );
          }
          off += f.size;
        }
        if (def.globalNum === 20) {
          if (vals.get(7) === 215 && vals.get(0) === degToSemicircles(46.56157)) {
            foundRecord = true;
          }
        } else if (def.globalNum === 19) {
          if (vals.get(25) === 2 && vals.get(39) === 58) foundLapVirtual = true;
        } else if (def.globalNum === 18) {
          if (vals.get(5) === 2 && vals.get(6) === 58) foundSessionVirtual = true;
        }
      }
    }

    expect(foundRecord).toBe(true);
    expect(foundLapVirtual).toBe(true);
    expect(foundSessionVirtual).toBe(true);
  });

  it('exports FIT device_info, pause/resume timer events, elapsed vs timer time, and multi-lap virtual activities', () => {
    const t0 = 1735160000000;
    const summary = {
      id: 'fit-multi',
      routeId: 'alpine-sunrise',
      routeName: 'Alpine Sunrise Pass',
      startedAtIso: new Date(t0).toISOString(),
      endedAtIso: new Date(t0 + 60000).toISOString(),
      durationSec: 40,
      distanceM: 320,
      elevationGainM: 12,
      avgPowerW: 220,
      maxPowerW: 340,
      avgSpeedKmh: 28.8,
      avgCadenceRpm: 88,
      avgHeartRateBpm: 150,
      kilojoules: 8.8,
      xpEarned: 60,
      segmentsCompleted: 1,
      samples: [
        { timestampMs: t0, elapsedSec: 0, distanceM: 0, elevationM: 1180, speedKmh: 28, powerW: 200, cadenceRpm: 85, heartRateBpm: 140, lat: 46.56, lon: 8.33 },
        { timestampMs: t0 + 10000, elapsedSec: 10, distanceM: 80, elevationM: 1183, speedKmh: 29, powerW: 210, cadenceRpm: 88, heartRateBpm: 145, lat: 46.561, lon: 8.331 },
        { timestampMs: t0 + 40000, elapsedSec: 20, distanceM: 160, elevationM: 1186, speedKmh: 29, powerW: 230, cadenceRpm: 90, heartRateBpm: 152, lat: 46.562, lon: 8.332 },
        { timestampMs: t0 + 50000, elapsedSec: 40, distanceM: 320, elevationM: 1192, speedKmh: 30, powerW: 240, cadenceRpm: 92, heartRateBpm: 158, lat: 46.563, lon: 8.333 },
      ],
      pauses: [{ pausedAtMs: t0 + 15000, resumedAtMs: t0 + 35000 }],
      laps: [
        { label: 'Warmup', trigger: 'workout' as const, startTimestampMs: t0, endTimestampMs: t0 + 15000, startElapsedSec: 0, endElapsedSec: 15, startDistanceM: 0, endDistanceM: 120, avgPowerW: 205, maxPowerW: 220, avgCadenceRpm: 86, avgHeartRateBpm: 142, kilojoules: 3.1 },
        { label: 'Interval', trigger: 'workout' as const, startTimestampMs: t0 + 35000, endTimestampMs: t0 + 60000, startElapsedSec: 15, endElapsedSec: 40, startDistanceM: 120, endDistanceM: 320, avgPowerW: 235, maxPowerW: 340, avgCadenceRpm: 91, avgHeartRateBpm: 155, kilojoules: 5.7 },
      ],
    };

    const fit = exportRideToFit(summary);
    const dv = new DataView(fit.buffer);
    expect(fitCrc16(fit, 0, fit.length)).toBe(0);

    const defs = new Map<number, { globalNum: number; fields: Array<{ num: number; size: number }> }>();
    let off = 14;
    let deviceInfoCount = 0;
    let timerStopCount = 0;
    let lapCount = 0;
    let sessionNumLaps = 0;
    let sessionElapsedMs = 0;
    let sessionTimerMs = 0;

    while (off < fit.length - 2) {
      const hdr = fit[off++];
      const localNum = hdr & 0x0f;
      if ((hdr & 0x40) !== 0) {
        off += 2;
        const globalNum = dv.getUint16(off, true);
        off += 2;
        const count = fit[off++];
        const fields: Array<{ num: number; size: number }> = [];
        for (let i = 0; i < count; i++) {
          fields.push({ num: fit[off], size: fit[off + 1] });
          off += 3;
        }
        defs.set(localNum, { globalNum, fields });
      } else {
        const def = defs.get(localNum)!;
        const vals = new Map<number, number>();
        for (const f of def.fields) {
          if (f.size === 1) vals.set(f.num, dv.getUint8(off));
          else if (f.size === 2) vals.set(f.num, dv.getUint16(off, true));
          else if (f.size === 4) vals.set(f.num, dv.getUint32(off, true));
          off += f.size;
        }
        if (def.globalNum === 23) deviceInfoCount += 1;
        if (def.globalNum === 21 && vals.get(1) === 4) timerStopCount += 1;
        if (def.globalNum === 19) {
          lapCount += 1;
          expect(vals.get(39)).toBe(58);
        }
        if (def.globalNum === 18) {
          sessionNumLaps = vals.get(26) ?? 0;
          sessionElapsedMs = vals.get(7) ?? 0;
          sessionTimerMs = vals.get(8) ?? 0;
        }
      }
    }

    expect(deviceInfoCount).toBe(1);
    expect(timerStopCount).toBe(2); // 1 mid-ride pause + 1 final stop_all
    expect(lapCount).toBe(2);
    expect(sessionNumLaps).toBe(2);
    expect(sessionElapsedMs).toBeGreaterThan(sessionTimerMs);

    const tcx = exportRideToTcx(summary);
    expect((tcx.match(/<Lap /g) ?? []).length).toBe(2);
    expect((tcx.match(/<Track>/g) ?? []).length).toBe(2);
  });

  it('exports valid FIT and TCX even with empty samples, unsorted/backward timestamps, and XML special chars', () => {
    const t0 = 1735160000000;
    const emptySummary = {
      id: 'empty-1',
      routeId: 'alpine-sunrise',
      routeName: 'Col <d\'Izoard> & "Test"',
      startedAtIso: new Date(t0).toISOString(),
      endedAtIso: new Date(t0 + 10000).toISOString(),
      durationSec: 10,
      distanceM: 0,
      elevationGainM: 0,
      avgPowerW: 150,
      maxPowerW: 150,
      avgSpeedKmh: 0,
      avgCadenceRpm: 0,
      avgHeartRateBpm: null,
      kilojoules: 1.5,
      xpEarned: 0,
      segmentsCompleted: 0,
      samples: [],
    };
    const emptyFit = exportRideToFit(emptySummary);
    expect(fitCrc16(emptyFit, 0, 14)).toBe(0);
    expect(fitCrc16(emptyFit, 0, emptyFit.length)).toBe(0);

    const emptyTcx = exportRideToTcx(emptySummary);
    expect(emptyTcx).toContain('&lt;d\'Izoard&gt; &amp; &quot;Test&quot;');
    expect(emptyTcx).toContain('<Position>');

    const messyFit = exportRideToFit({
      ...emptySummary,
      samples: [
        { timestampMs: t0 + 5000, elapsedSec: 5, distanceM: 40, elevationM: -600, speedKmh: 28, powerW: 2500, cadenceRpm: 300, heartRateBpm: null },
        { timestampMs: t0 + 2000, elapsedSec: 2, distanceM: 45, elevationM: 9000, speedKmh: 30, powerW: 100, cadenceRpm: 80, heartRateBpm: 150 },
        { timestampMs: t0 + 2000, elapsedSec: 2, distanceM: 50, elevationM: 1000, speedKmh: 31, powerW: 120, cadenceRpm: 82, heartRateBpm: 152 },
      ],
      pauses: [
        { pausedAtMs: t0 + 4000, resumedAtMs: t0 + 4000 }, // zero-length ignored
        { pausedAtMs: t0 + 3000, resumedAtMs: t0 + 9000 },
      ],
    });
    expect(fitCrc16(messyFit, 0, 14)).toBe(0);
    expect(fitCrc16(messyFit, 0, messyFit.length)).toBe(0);
  });

  it('stress-tests 3-hour (10,800 sample) FIT export with exact header size and CRC integrity', () => {
    const t0 = 1735160000000;
    const samples = Array.from({ length: 10800 }, (_, i) => ({
      timestampMs: t0 + i * 1000,
      elapsedSec: i,
      distanceM: i * 8,
      elevationM: 1000 + (i % 100),
      speedKmh: 28.8,
      powerW: 200,
      cadenceRpm: 88,
      heartRateBpm: 145,
      lat: 46.5 + i * 0.00001,
      lon: 8.3 + i * 0.00001,
    }));
    const fit = exportRideToFit({
      id: 'fit-3h',
      routeId: 'alpine-sunrise',
      routeName: 'Endurance 3h',
      startedAtIso: new Date(t0).toISOString(),
      endedAtIso: new Date(t0 + 10800 * 1000).toISOString(),
      durationSec: 10800,
      distanceM: 86400,
      elevationGainM: 1200,
      avgPowerW: 200,
      maxPowerW: 200,
      avgSpeedKmh: 28.8,
      avgCadenceRpm: 88,
      avgHeartRateBpm: 145,
      kilojoules: 2160,
      xpEarned: 5000,
      segmentsCompleted: 0,
      samples,
    });
    const dv = new DataView(fit.buffer);
    expect(dv.getUint32(4, true)).toBe(fit.length - 16);
    expect(fitCrc16(fit, 0, 14)).toBe(0);
    expect(fitCrc16(fit, 0, fit.length)).toBe(0);
  });
});
