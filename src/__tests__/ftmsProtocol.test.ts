import { describe, expect, it } from 'vitest';
import {
  FTMS_RESULT_CODES,
  encodeRequestControl,
  encodeSimulationParams,
  encodeStartOrResume,
  encodeTargetPower,
  encodeTargetResistanceLevel,
  parseCyclingPowerMeasurement,
  parseFtmsControlPointResponse,
  parseHeartRateMeasurement,
  parseIndoorBikeData,
  parseSupportedPowerRange,
  parseSupportedResistanceRange,
} from '../services/ftmsProtocol';
import { computeEffectiveTrainerGrade, smoothGradePct } from '../services/virtualDrivetrain';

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
  it('treats gear 12 as neutral and scales route slope by trainer difficulty (50% downhill)', () => {
    expect(computeEffectiveTrainerGrade(6, 12, 50)).toBeCloseTo(3, 2);
    expect(computeEffectiveTrainerGrade(-6, 12, 100)).toBeCloseTo(-3, 2);
    expect(computeEffectiveTrainerGrade(0, 16, 100)).toBeCloseTo(2.6, 2);
    expect(computeEffectiveTrainerGrade(0, 8, 100)).toBeCloseTo(-2.6, 2);
    expect(computeEffectiveTrainerGrade(25, 24, 100)).toBe(20);
    expect(computeEffectiveTrainerGrade(-15, 1, 100)).toBe(-10);
  });

  it('smooths noisy route grades exponentially', () => {
    const step1 = smoothGradePct(0, 10, 0.5, 1.0);
    expect(step1).toBeGreaterThan(3);
    expect(step1).toBeLessThan(5);
    const step2 = smoothGradePct(step1, 10, 5.0, 1.0);
    expect(step2).toBeGreaterThan(9.5);
  });
});

describe('FTMS Control Point indications, ranges & bridged HR', () => {
  it('parses Bit 7 avg power, skips Bit 8 energy, and parses Bit 9 bridged heart rate', () => {
    const buf = new ArrayBuffer(2 + 2 + 2 + 5 + 1);
    const v = new DataView(buf);
    v.setUint16(0, 0x03c1, true); // Bit0=1 (no speed), Bit6 power, Bit7 avgPower, Bit8 energy, Bit9 HR
    v.setInt16(2, 240, true);
    v.setInt16(4, 215, true);
    // 5 bytes energy skipped (offsets 6..10)
    v.setUint8(11, 152);
    const parsed = parseIndoorBikeData(v);
    expect(parsed.powerW).toBe(240);
    expect(parsed.avgPowerW).toBe(215);
    expect(parsed.heartRateBpm).toBe(152);
  });

  it('parses FTMS 0x80 control point indications and supported power/resistance ranges', () => {
    expect(parseFtmsControlPointResponse(makeDataView([0x80, 0x11, FTMS_RESULT_CODES.NOT_SUPPORTED]))).toEqual({
      requestOpCode: 0x11,
      resultCode: 0x02,
    });
    expect(parseFtmsControlPointResponse(makeDataView([0x05, 0x00, 0x01]))).toBeNull();

    const pBuf = new ArrayBuffer(6);
    const pv = new DataView(pBuf);
    pv.setInt16(0, 30, true);
    pv.setInt16(2, 1200, true);
    pv.setUint16(4, 5, true);
    expect(parseSupportedPowerRange(pv)).toEqual({ minW: 30, maxW: 1200, incrementW: 5 });

    const rBuf = new ArrayBuffer(6);
    const rv = new DataView(rBuf);
    rv.setInt16(0, 0, true);
    rv.setInt16(2, 200, true);
    rv.setUint16(4, 1, true);
    expect(parseSupportedResistanceRange(rv)).toEqual({ min: 0, max: 200, increment: 1 });
  });

  it('survives empty/1-byte buffers and truncated flag boundaries without throwing', () => {
    expect(parseIndoorBikeData(makeDataView([]))).toEqual({});
    expect(parseIndoorBikeData(makeDataView([0xff]))).toEqual({});
    // Truncated at Bit 4 (distance needs 3B), Bit 7, Bit 8 (5B), Bit 9 (1B)
    expect(parseIndoorBikeData(makeDataView([0x11, 0x00, 0x01, 0x02])).totalDistanceM).toBeUndefined();
    expect(parseIndoorBikeData(makeDataView([0xc1, 0x03, 0x10, 0x00])).heartRateBpm).toBeUndefined();
    expect(parseFtmsControlPointResponse(makeDataView([]))).toBeNull();
    expect(parseSupportedPowerRange(makeDataView([0, 0, 0]))).toBeNull();
    expect(parseSupportedResistanceRange(makeDataView([0, 0, 0]))).toBeNull();
    expect(parseHeartRateMeasurement(makeDataView([]))).toBeNull();
    expect(parseHeartRateMeasurement(makeDataView([0x01, 0x80]))).toBeNull();
    expect(parseCyclingPowerMeasurement(makeDataView([0x00, 0x00])).powerW).toBe(0);
    expect(parseCyclingPowerMeasurement(makeDataView([0x01, 0x00, 0x64, 0x00])).powerW).toBe(100);
  });

  it('drops CPS crank cadence to 0 after idle timeout and sanitizes non-finite encoder inputs', () => {
    const pkt = (p: number, r: number, t: number) => {
      const b = new ArrayBuffer(8);
      const v = new DataView(b);
      v.setUint16(0, 0x0020, true);
      v.setInt16(2, p, true);
      v.setUint16(4, r, true);
      v.setUint16(6, t, true);
      return v;
    };
    const a = parseCyclingPowerMeasurement(pkt(200, 10, 1000), undefined, 1000);
    const b = parseCyclingPowerMeasurement(pkt(200, 12, 2024), a.crankState, 2000);
    expect(b.cadenceRpm).toBeGreaterThan(100);
    const hold = parseCyclingPowerMeasurement(pkt(0, 12, 2024), b.crankState, 4000);
    expect(hold.cadenceRpm).toBe(b.cadenceRpm);
    const drop = parseCyclingPowerMeasurement(pkt(0, 12, 2024), hold.crankState, 5500);
    expect(drop.cadenceRpm).toBe(0);

    expect(new DataView(encodeTargetPower(Number.NaN).buffer).getInt16(1, true)).toBe(100);
    expect(new DataView(encodeTargetPower(Number.POSITIVE_INFINITY).buffer).getInt16(1, true)).toBe(100);
    expect(new DataView(encodeSimulationParams({ gradePct: Number.NaN, crr: Number.NaN, cw: Number.NaN }).buffer).getInt16(3, true)).toBe(0);
    expect(Array.from(encodeTargetResistanceLevel(Number.NaN))).toEqual([0x04, 0]);
  });
});
