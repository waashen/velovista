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
});
