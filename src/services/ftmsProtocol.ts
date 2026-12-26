export const FTMS_SERVICE_UUID = 0x1826;
export const CPS_SERVICE_UUID = 0x1818;
export const CSC_SERVICE_UUID = 0x1816;
export const HRS_SERVICE_UUID = 0x180d;

export const INDOOR_BIKE_DATA_UUID = 0x2ad2;
export const FTMS_FEATURE_UUID = 0x2acc;
export const SUPPORTED_RESISTANCE_RANGE_UUID = 0x2ad6;
export const SUPPORTED_POWER_RANGE_UUID = 0x2ad8;
export const FTMS_CONTROL_POINT_UUID = 0x2ad9;
export const CYCLING_POWER_MEASUREMENT_UUID = 0x2a63;
export const HEART_RATE_MEASUREMENT_UUID = 0x2a37;

export const FTMS_RESULT_CODES = {
  SUCCESS: 0x01,
  NOT_SUPPORTED: 0x02,
  INVALID_PARAMETER: 0x03,
  OPERATION_FAILED: 0x04,
  CONTROL_NOT_PERMITTED: 0x05,
} as const;

export interface ParsedIndoorBikeData {
  speedKmh?: number;
  avgSpeedKmh?: number;
  cadenceRpm?: number;
  avgCadenceRpm?: number;
  totalDistanceM?: number;
  resistanceLevel?: number;
  powerW?: number;
  avgPowerW?: number;
  heartRateBpm?: number;
}

export interface CrankRevState {
  revs: number;
  time1024: number;
  lastChangeMs: number;
  lastCadenceRpm: number;
}

export interface ParsedCyclingPower {
  powerW: number;
  cadenceRpm?: number;
  crankState?: CrankRevState;
}

import { clamp } from '../utils/math';
import { computeEffectiveTrainerGrade } from './virtualDrivetrain';
import type {
  FtmsControlResponse,
  FtmsPowerRange,
  FtmsResistanceRange,
} from '../core/devices/types';

export { clamp, computeEffectiveTrainerGrade };

/**
 * Parses FTMS Indoor Bike Data characteristic (0x2AD2).
 * Note: Bit 0 (More Data) is inverted per Bluetooth SIG spec:
 *   0 = Instantaneous Speed IS present
 *   1 = Instantaneous Speed is NOT present
 * Note: Bit 4 (Total Distance) is Uint24 (3 bytes).
 */
export function parseIndoorBikeData(view: DataView): ParsedIndoorBikeData {
  const result: ParsedIndoorBikeData = {};
  if (view.byteLength < 2) {
    return result;
  }

  const flags = view.getUint16(0, true);
  let offset = 2;

  // Bit 0: More Data (0 means Instantaneous Speed present)
  if ((flags & 0x0001) === 0) {
    if (offset + 2 <= view.byteLength) {
      result.speedKmh = view.getUint16(offset, true) / 100;
      offset += 2;
    } else {
      return result;
    }
  }

  // Bit 1: Average Speed present (Uint16, 0.01 km/h)
  if ((flags & 0x0002) !== 0) {
    if (offset + 2 <= view.byteLength) {
      result.avgSpeedKmh = view.getUint16(offset, true) / 100;
      offset += 2;
    } else {
      return result;
    }
  }

  // Bit 2: Instantaneous Cadence present (Uint16, 0.5 rpm)
  if ((flags & 0x0004) !== 0) {
    if (offset + 2 <= view.byteLength) {
      result.cadenceRpm = view.getUint16(offset, true) * 0.5;
      offset += 2;
    } else {
      return result;
    }
  }

  // Bit 3: Average Cadence present (Uint16, 0.5 rpm)
  if ((flags & 0x0008) !== 0) {
    if (offset + 2 <= view.byteLength) {
      result.avgCadenceRpm = view.getUint16(offset, true) * 0.5;
      offset += 2;
    } else {
      return result;
    }
  }

  // Bit 4: Total Distance present (Uint24, 1 meter — 3 bytes!)
  if ((flags & 0x0010) !== 0) {
    if (offset + 3 <= view.byteLength) {
      result.totalDistanceM =
        view.getUint8(offset) |
        (view.getUint8(offset + 1) << 8) |
        (view.getUint8(offset + 2) << 16);
      offset += 3;
    } else {
      return result;
    }
  }

  // Bit 5: Resistance Level present (Int16)
  if ((flags & 0x0020) !== 0) {
    if (offset + 2 <= view.byteLength) {
      result.resistanceLevel = view.getInt16(offset, true);
      offset += 2;
    } else {
      return result;
    }
  }

  // Bit 6: Instantaneous Power present (Int16, 1 W)
  if ((flags & 0x0040) !== 0) {
    if (offset + 2 <= view.byteLength) {
      result.powerW = view.getInt16(offset, true);
      offset += 2;
    } else {
      return result;
    }
  }

  // Bit 7: Average Power present (Int16, 1 W)
  if ((flags & 0x0080) !== 0) {
    if (offset + 2 <= view.byteLength) {
      result.avgPowerW = view.getInt16(offset, true);
      offset += 2;
    } else {
      return result;
    }
  }

  // Bit 8: Expended Energy present (Uint16 total + Uint16/h + Uint8/min = 5 bytes)
  if ((flags & 0x0100) !== 0) {
    if (offset + 5 <= view.byteLength) {
      offset += 5;
    } else {
      return result;
    }
  }

  // Bit 9: Heart Rate present (Uint8, bpm — trainer-bridged HR)
  if ((flags & 0x0200) !== 0) {
    if (offset + 1 <= view.byteLength) {
      const hr = view.getUint8(offset);
      if (hr > 0) result.heartRateBpm = hr;
      offset += 1;
    } else {
      return result;
    }
  }

  return result;
}

/**
 * Parses FTMS Control Point indication response (opcode 0x80).
 *   Byte 0: 0x80 Response Code
 *   Byte 1: Request Op Code
 *   Byte 2: Result Code (0x01 Success, 0x02 Not Supported, 0x03 Invalid Param, 0x04 Op Failed, 0x05 Not Permitted)
 */
export function parseFtmsControlPointResponse(view: DataView): FtmsControlResponse | null {
  if (view.byteLength < 3 || view.getUint8(0) !== 0x80) return null;
  return {
    requestOpCode: view.getUint8(1),
    resultCode: view.getUint8(2),
  };
}

/**
 * Parses FTMS Supported Power Range characteristic (0x2AD8).
 */
export function parseSupportedPowerRange(view: DataView): FtmsPowerRange | null {
  if (view.byteLength < 6) return null;
  const minW = view.getInt16(0, true);
  const maxW = view.getInt16(2, true);
  const incrementW = view.getUint16(4, true);
  if (maxW <= minW) return null;
  return { minW, maxW, incrementW: Math.max(1, incrementW) };
}

/**
 * Parses FTMS Supported Resistance Level Range characteristic (0x2AD6).
 */
export function parseSupportedResistanceRange(view: DataView): FtmsResistanceRange | null {
  if (view.byteLength < 6) return null;
  const min = view.getInt16(0, true);
  const max = view.getInt16(2, true);
  const increment = view.getUint16(4, true);
  if (max <= min) return null;
  return { min, max, increment: Math.max(1, increment) };
}

/**
 * Parses Cycling Power Measurement characteristic (0x2A63) fallback.
 * Computes cadence from crank revolution deltas with 16-bit wraparound handling.
 */
export function parseCyclingPowerMeasurement(
  view: DataView,
  prevCrank?: CrankRevState,
  nowMs: number = Date.now(),
): ParsedCyclingPower {
  if (view.byteLength < 4) {
    return { powerW: 0, crankState: prevCrank };
  }

  const flags = view.getUint16(0, true);
  const powerW = view.getInt16(2, true);
  let offset = 4;

  // Bit 0: Pedal Power Balance (1 byte)
  if ((flags & 0x0001) !== 0) {
    if (offset + 1 > view.byteLength) return { powerW, crankState: prevCrank };
    offset += 1;
  }

  // Bit 2: Accumulated Torque (2 bytes)
  if ((flags & 0x0004) !== 0) {
    if (offset + 2 > view.byteLength) return { powerW, crankState: prevCrank };
    offset += 2;
  }

  // Bit 4: Wheel Revolution Data (4 + 2 = 6 bytes)
  if ((flags & 0x0010) !== 0) {
    if (offset + 6 > view.byteLength) return { powerW, crankState: prevCrank };
    offset += 6;
  }

  // Bit 5: Crank Revolution Data (2 + 2 = 4 bytes)
  if ((flags & 0x0020) !== 0 && offset + 4 <= view.byteLength) {
    const revs = view.getUint16(offset, true);
    const time1024 = view.getUint16(offset + 2, true);

    if (!prevCrank) {
      return {
        powerW,
        cadenceRpm: 0,
        crankState: { revs, time1024, lastChangeMs: nowMs, lastCadenceRpm: 0 },
      };
    }

    const dRevs = (revs - prevCrank.revs) & 0xffff;
    const dTimeTicks = (time1024 - prevCrank.time1024) & 0xffff;

    if (dRevs > 0 && dTimeTicks > 0) {
      const dtSec = dTimeTicks / 1024;
      const rpm = clamp((dRevs / dtSec) * 60, 0, 220);
      return {
        powerW,
        cadenceRpm: Math.round(rpm * 10) / 10,
        crankState: {
          revs,
          time1024,
          lastChangeMs: nowMs,
          lastCadenceRpm: Math.round(rpm * 10) / 10,
        },
      };
    }

    // No new crank revolutions: hold last value up to 2.5s, drop to 0 after 3s idle
    const idleMs = nowMs - prevCrank.lastChangeMs;
    const cadenceRpm = idleMs > 3000 ? 0 : idleMs > 2500 ? 0 : prevCrank.lastCadenceRpm;
    return {
      powerW,
      cadenceRpm,
      crankState: {
        ...prevCrank,
        lastCadenceRpm: cadenceRpm,
      },
    };
  }

  return { powerW, crankState: prevCrank };
}

/**
 * Parses Heart Rate Measurement characteristic (0x2A37).
 */
export function parseHeartRateMeasurement(view: DataView): number | null {
  if (view.byteLength < 2) return null;
  const flags = view.getUint8(0);
  const isUint16 = (flags & 0x01) !== 0;
  if (isUint16) {
    if (view.byteLength < 3) return null;
    return view.getUint16(1, true);
  }
  return view.getUint8(1);
}

/** Opcode 0x00: Request Control */
export function encodeRequestControl(): Uint8Array {
  return new Uint8Array([0x00]);
}

/** Opcode 0x07: Start or Resume */
export function encodeStartOrResume(): Uint8Array {
  return new Uint8Array([0x07]);
}

/** Opcode 0x05: Set Target Power (ERG mode), Int16LE watts clamped [25, 1500] */
export function encodeTargetPower(watts: number): Uint8Array {
  const safe = Number.isFinite(watts) ? watts : 100;
  const clamped = Math.round(clamp(safe, 25, 1500));
  const buf = new ArrayBuffer(3);
  const view = new DataView(buf);
  view.setUint8(0, 0x05);
  view.setInt16(1, clamped, true);
  return new Uint8Array(buf);
}

export interface SimulationParamsInput {
  gradePct: number;
  crr?: number;
  cw?: number;
  windMps?: number;
}

/**
 * Opcode 0x11: Set Indoor Bike Simulation Parameters (7 bytes).
 *   Byte 0:   0x11
 *   Byte 1-2: Wind Speed (Int16LE, 0.001 m/s)
 *   Byte 3-4: Grade (Int16LE, 0.01 %, clamped [-15, 25])
 *   Byte 5:   Crr (Uint8, 0.0001 unitless)
 *   Byte 6:   Cw (Uint8, 0.01 kg/m)
 */
export function encodeSimulationParams({
  gradePct,
  crr = 0.004,
  cw = 0.51,
  windMps = 0,
}: SimulationParamsInput): Uint8Array {
  const safeGrade = Number.isFinite(gradePct) ? gradePct : 0;
  const safeCrr = Number.isFinite(crr) ? crr : 0.004;
  const safeCw = Number.isFinite(cw) ? cw : 0.51;
  const safeWind = Number.isFinite(windMps) ? windMps : 0;
  const buf = new ArrayBuffer(7);
  const view = new DataView(buf);
  view.setUint8(0, 0x11);
  view.setInt16(1, Math.round(clamp(safeWind, -30, 30) * 1000), true);
  view.setInt16(3, Math.round(clamp(safeGrade, -15, 25) * 100), true);
  view.setUint8(5, Math.round(clamp(safeCrr * 10000, 0, 255)));
  view.setUint8(6, Math.round(clamp(safeCw * 100, 0, 255)));
  return new Uint8Array(buf);
}

/** Opcode 0x04: Set Target Resistance Level fallback (0..200 tenths) */
export function encodeTargetResistanceLevel(levelTenths: number): Uint8Array {
  const safe = Number.isFinite(levelTenths) ? levelTenths : 0;
  const clamped = Math.round(clamp(safe, 0, 200));
  return new Uint8Array([0x04, clamped]);
}


