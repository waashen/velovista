import { describe, expect, it } from 'vitest';
import {
  encodeRequestControl,
  encodeSimulationParams,
  encodeStartOrResume,
  encodeTargetPower,
  encodeTargetResistanceLevel,
  parseCyclingPowerMeasurement,
  parseHeartRateMeasurement,
  parseIndoorBikeData,
} from '../services/ftmsProtocol';
import { computeEffectiveTrainerGrade } from '../services/virtualDrivetrain';

function makeDataView(bytes: number[]): DataView {
  return new DataView(new Uint8Array(bytes).buffer);
}

describe('FTMS Indoor Bike Data parser (0x2AD2)', () => {
  it('parses speed when Bit 0 is 0, cadence (0.5 rpm), Uint24 distance, and signed power', () => {
    const buf = new ArrayBuffer(2 + 2 + 2 + 3 + 2);
    const view = new DataView(buf);
    view.setUint16(0, 0x0054, true);
    view.setUint16(2, 3250, true); // 32.50 km/h
    view.setUint16(4, 178, true); // 89.0 rpm
    view.setUint8(6, 0x40);
    view.setUint8(7, 0xe2);
    view.setUint8(8, 0x01);
    view.setInt16(9, 245, true); // 245 W

    const parsed = parseIndoorBikeData(view);
    expect(parsed.speedKmh).toBeCloseTo(32.5, 2);
    expect(parsed.cadenceRpm).toBeCloseTo(89, 2);
    expect(parsed.totalDistanceM).toBe(123456);
    expect(parsed.powerW).toBe(245);
  });

  it('omits speed when Bit 0 (More Data) is 1', () => {
    const buf = new ArrayBuffer(2 + 2 + 2);
    const view = new DataView(buf);
    view.setUint16(0, 0x0045, true);
    view.setUint16(2, 190, true); // 95.0 rpm
    view.setInt16(4, 310, true); // 310 W

    const parsed = parseIndoorBikeData(view);
    expect(parsed.speedKmh).toBeUndefined();
    expect(parsed.cadenceRpm).toBeCloseTo(95, 2);
    expect(parsed.powerW).toBe(310);
  });

  it('handles truncated packets safely without throwing RangeError', () => {
    const view = makeDataView([0x54, 0x00, 0x10]);
    const parsed = parseIndoorBikeData(view);
    expect(parsed.speedKmh).toBeUndefined();
    expect(parsed.powerW).toBeUndefined();
  });
});

describe('Cycling Power Measurement parser (0x2A63)', () => {
  it('computes cadence accurately across 16-bit crank revolution wraparound', () => {
    const makePacket = (power: number, revs: number, time1024: number) => {
      const buf = new ArrayBuffer(8);
      const v = new DataView(buf);
      v.setUint16(0, 0x0020, true);
      v.setInt16(2, power, true);
      v.setUint16(4, revs, true);
      v.setUint16(6, time1024, true);
      return v;
    };

    const first = parseCyclingPowerMeasurement(makePacket(200, 65535, 65000), undefined, 1000);
    const second = parseCyclingPowerMeasurement(makePacket(215, 2, 1512), first.crankState, 3000);

    expect(second.powerW).toBe(215);
    expect(second.cadenceRpm).toBeCloseTo(90, 1);
  });
});

describe('Heart Rate Measurement parser (0x2A37)', () => {
  it('parses 8-bit and 16-bit HR values', () => {
    expect(parseHeartRateMeasurement(makeDataView([0x00, 148]))).toBe(148);
    expect(parseHeartRateMeasurement(makeDataView([0x01, 0x04, 0x01]))).toBe(260);
  });
});

describe('FTMS Control Point encoders (0x2AD9)', () => {
  it('encodes request control and start/resume opcodes', () => {
    expect(Array.from(encodeRequestControl())).toEqual([0x00]);
    expect(Array.from(encodeStartOrResume())).toEqual([0x07]);
  });

  it('encodes ERG target power (0x05) with clamping', () => {
    const pkt = encodeTargetPower(235.4);
    const v = new DataView(pkt.buffer);
    expect(v.getUint8(0)).toBe(0x05);
    expect(v.getInt16(1, true)).toBe(235);

    const low = new DataView(encodeTargetPower(5).buffer);
    expect(low.getInt16(1, true)).toBe(25);
  });

  it('encodes simulation params (0x11) for positive and negative grades', () => {
    const uphill = encodeSimulationParams({ gradePct: 6.5, crr: 0.004, cw: 0.51, windMps: 0 });
    const vu = new DataView(uphill.buffer);
    expect(uphill.byteLength).toBe(7);
    expect(vu.getUint8(0)).toBe(0x11);
    expect(vu.getInt16(1, true)).toBe(0);
    expect(vu.getInt16(3, true)).toBe(650);
    expect(vu.getUint8(5)).toBe(40);
    expect(vu.getUint8(6)).toBe(51);

    const downhill = encodeSimulationParams({ gradePct: -4.25 });
    const vd = new DataView(downhill.buffer);
    expect(vd.getInt16(3, true)).toBe(-425);
  });

  it('encodes target resistance fallback (0x04)', () => {
    expect(Array.from(encodeTargetResistanceLevel(120.6))).toEqual([0x04, 121]);
  });
});

describe('Virtual shifting effective grade math', () => {
  it('treats gear 12 as neutral and scales route slope by trainer difficulty', () => {
    expect(computeEffectiveTrainerGrade(6, 12, 50)).toBeCloseTo(3, 2);
    expect(computeEffectiveTrainerGrade(0, 16, 100)).toBeCloseTo(2.6, 2);
    expect(computeEffectiveTrainerGrade(0, 8, 100)).toBeCloseTo(-2.6, 2);
    expect(computeEffectiveTrainerGrade(25, 24, 100)).toBe(20);
    expect(computeEffectiveTrainerGrade(-15, 1, 100)).toBe(-10);
  });
});
