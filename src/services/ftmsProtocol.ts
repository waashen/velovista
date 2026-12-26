export const FTMS_SERVICE_UUID = 0x1826;
export const CPS_SERVICE_UUID = 0x1818;
export const CSC_SERVICE_UUID = 0x1816;
export const HRS_SERVICE_UUID = 0x180d;

export const INDOOR_BIKE_DATA_UUID = 0x2ad2;
export const FTMS_CONTROL_POINT_UUID = 0x2ad9;
export const CYCLING_POWER_MEASUREMENT_UUID = 0x2a63;
export const HEART_RATE_MEASUREMENT_UUID = 0x2a37;

export interface ParsedIndoorBikeData {
  speedKmh?: number;
  avgSpeedKmh?: number;
  cadenceRpm?: number;
  avgCadenceRpm?: number;
  totalDistanceM?: number;
  resistanceLevel?: number;
  powerW?: number;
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

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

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

  return result;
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
  const clamped = Math.round(clamp(watts, 25, 1500));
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
  const buf = new ArrayBuffer(7);
  const view = new DataView(buf);
  view.setUint8(0, 0x11);
  view.setInt16(1, Math.round(clamp(windMps, -30, 30) * 1000), true);
  view.setInt16(3, Math.round(clamp(gradePct, -15, 25) * 100), true);
  view.setUint8(5, Math.round(clamp(crr * 10000, 0, 255)));
  view.setUint8(6, Math.round(clamp(cw * 100, 0, 255)));
  return new Uint8Array(buf);
}

/** Opcode 0x04: Set Target Resistance Level fallback (0..200 tenths) */
export function encodeTargetResistanceLevel(levelTenths: number): Uint8Array {
  const clamped = Math.round(clamp(levelTenths, 0, 200));
  return new Uint8Array([0x04, clamped]);
}

/**
 * Computes effective trainer resistance grade combining real route slope
 * scaled by trainer difficulty with the 24-speed virtual gear offset.
 * Gear 12 = neutral (0% offset); each step shifts ~0.65% grade.
 */
export function computeEffectiveTrainerGrade(
  routeGradePct: number,
  virtualGear: number,
  trainerDifficultyPct: number,
): number {
  const clampedGear = clamp(Math.round(virtualGear), 1, 24);
  const gearGradeOffset = (clampedGear - 12) * 0.65;
  const scaledRoute = routeGradePct * (clamp(trainerDifficultyPct, 0, 100) / 100);
  return Math.round(clamp(scaledRoute + gearGradeOffset, -10, 20) * 100) / 100;
}
