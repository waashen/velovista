import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CPS_SERVICE_UUID,
  CYCLING_POWER_MEASUREMENT_UUID,
  FTMS_CONTROL_POINT_UUID,
  FTMS_RESULT_CODES,
  FTMS_SERVICE_UUID,
  HEART_RATE_MEASUREMENT_UUID,
  HRS_SERVICE_UUID,
  INDOOR_BIKE_DATA_UUID,
  SUPPORTED_POWER_RANGE_UUID,
  SUPPORTED_RESISTANCE_RANGE_UUID,
} from '../services/ftmsProtocol';
import {
  TrainerBluetoothManager,
  type BluetoothTelemetryPayload,
  type HrStatusPayload,
  type TrainerStatusPayload,
} from '../services/trainerBluetooth';

type Listener = (ev: Event) => void;

class MockCharacteristic {
  value: DataView | null = null;
  started = false;
  writes: Uint8Array[] = [];
  private listeners = new Map<string, Listener[]>();
  readImpl?: () => Promise<DataView>;
  writeImpl?: (data: ArrayBuffer) => Promise<void>;

  addEventListener(type: string, cb: Listener): void {
    const arr = this.listeners.get(type) ?? [];
    arr.push(cb);
    this.listeners.set(type, arr);
  }

  removeEventListener(type: string, cb: Listener): void {
    const arr = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      arr.filter((fn) => fn !== cb),
    );
  }

  async startNotifications(): Promise<MockCharacteristic> {
    this.started = true;
    return this;
  }

  async readValue(): Promise<DataView> {
    if (this.readImpl) return this.readImpl();
    throw new Error('Not readable');
  }

  async writeValueWithResponse(buf: BufferSource): Promise<void> {
    const arr = buf instanceof ArrayBuffer ? new Uint8Array(buf) : new Uint8Array(buf.buffer);
    this.writes.push(arr.slice());
    if (this.writeImpl) await this.writeImpl(arr.slice().buffer);
  }

  async writeValue(buf: BufferSource): Promise<void> {
    await this.writeValueWithResponse(buf);
  }

  emitValue(bytes: number[] | DataView): void {
    this.value = bytes instanceof DataView ? bytes : new DataView(new Uint8Array(bytes).buffer);
    const ev = { target: this } as unknown as Event;
    for (const cb of this.listeners.get('characteristicvaluechanged') ?? []) {
      cb(ev);
    }
  }
}

class MockDevice {
  name: string;
  connected = false;
  services = new Map<number, Map<number, MockCharacteristic>>();
  private listeners = new Map<string, Listener[]>();
  connectImpl?: () => Promise<void>;

  gatt = {
    connected: false,
    connect: async () => {
      if (this.connectImpl) await this.connectImpl();
      this.connected = true;
      this.gatt.connected = true;
      return {
        getPrimaryService: async (uuid: number) => {
          const chars = this.services.get(uuid);
          if (!chars) throw new Error(`Service ${uuid} missing`);
          return {
            getCharacteristic: async (cUuid: number) => {
              const ch = chars.get(cUuid);
              if (!ch) throw new Error(`Characteristic ${cUuid} missing`);
              return ch;
            },
          };
        },
      };
    },
    disconnect: () => {
      this.connected = false;
      this.gatt.connected = false;
    },
  };

  constructor(name: string) {
    this.name = name;
  }

  addService(serviceUuid: number, chars: Record<number, MockCharacteristic>): void {
    const map = new Map<number, MockCharacteristic>();
    for (const [k, v] of Object.entries(chars)) map.set(Number(k), v);
    this.services.set(serviceUuid, map);
  }

  addEventListener(type: string, cb: Listener): void {
    const arr = this.listeners.get(type) ?? [];
    arr.push(cb);
    this.listeners.set(type, arr);
  }

  removeEventListener(type: string, cb: Listener): void {
    const arr = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      arr.filter((fn) => fn !== cb),
    );
  }

  triggerDisconnect(): void {
    this.connected = false;
    this.gatt.connected = false;
    for (const cb of this.listeners.get('gattserverdisconnected') ?? []) {
      cb({} as Event);
    }
  }
}

function makeIndoorBikePacket(opts: { powerW: number; cadenceRpm: number; hr?: number }): DataView {
  const hasHr = opts.hr !== undefined;
  const buf = new ArrayBuffer(hasHr ? 7 : 6);
  const v = new DataView(buf);
  const flags = 0x0045 | (hasHr ? 0x0200 : 0); // Bit0=1 (no speed), Bit2 cad, Bit6 power, optional Bit9 HR
  v.setUint16(0, flags, true);
  v.setUint16(2, Math.round(opts.cadenceRpm * 2), true);
  v.setInt16(4, opts.powerW, true);
  if (hasHr) v.setUint8(6, opts.hr!);
  return v;
}

function makeRangeBytes(min: number, max: number, inc: number): DataView {
  const buf = new ArrayBuffer(6);
  const v = new DataView(buf);
  v.setInt16(0, min, true);
  v.setInt16(2, max, true);
  v.setUint16(4, inc, true);
  return v;
}

describe('TrainerBluetoothManager stability & failure recovery', () => {
  let telemetryEvents: BluetoothTelemetryPayload[];
  let trainerStatuses: TrainerStatusPayload[];
  let hrStatuses: HrStatusPayload[];
  let origNav: PropertyDescriptor | undefined;
  let requestDeviceMock: ReturnType<typeof vi.fn>;
  let mgr: TrainerBluetoothManager;

  beforeEach(() => {
    vi.useFakeTimers();
    telemetryEvents = [];
    trainerStatuses = [];
    hrStatuses = [];
    requestDeviceMock = vi.fn();
    origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { bluetooth: { requestDevice: requestDeviceMock } },
    });
    mgr = new TrainerBluetoothManager({
      onTelemetry: (d) => telemetryEvents.push(d),
      onTrainerStatus: (s) => trainerStatuses.push(s),
      onHrStatus: (s) => hrStatuses.push(s),
    });
  });

  afterEach(() => {
    mgr.disconnect();
    vi.useRealTimers();
    if (origNav) {
      Object.defineProperty(globalThis, 'navigator', origNav);
    } else {
      Reflect.deleteProperty(globalThis, 'navigator');
    }
  });

  it('prevents FTMS + CPS cadence collision when a trainer exposes both services', async () => {
    const bikeData = new MockCharacteristic();
    const cp = new MockCharacteristic();
    const cpsPower = new MockCharacteristic();
    const dev = new MockDevice('KICKR Dual');
    dev.addService(FTMS_SERVICE_UUID, {
      [INDOOR_BIKE_DATA_UUID]: bikeData,
      [FTMS_CONTROL_POINT_UUID]: cp,
    });
    dev.addService(CPS_SERVICE_UUID, {
      [CYCLING_POWER_MEASUREMENT_UUID]: cpsPower,
    });
    requestDeviceMock.mockResolvedValueOnce(dev);

    await mgr.connectTrainer();
    expect(bikeData.started).toBe(true);
    expect(cpsPower.started).toBe(false);

    bikeData.emitValue(makeIndoorBikePacket({ powerW: 240, cadenceRpm: 91 }));
    cpsPower.emitValue([0x20, 0x00, 0x64, 0x00, 0x01, 0x00, 0x00, 0x04]);
    expect(telemetryEvents).toHaveLength(1);
    expect(telemetryEvents[0]).toMatchObject({ powerW: 240, cadenceRpm: 91 });
  });

  it('falls back cleanly to CPS when FTMS Indoor Bike Data is unavailable', async () => {
    const cp = new MockCharacteristic();
    const cpsPower = new MockCharacteristic();
    const dev = new MockDevice('CPS Only Meter');
    dev.addService(FTMS_SERVICE_UUID, {
      [FTMS_CONTROL_POINT_UUID]: cp,
    });
    dev.addService(CPS_SERVICE_UUID, {
      [CYCLING_POWER_MEASUREMENT_UUID]: cpsPower,
    });
    requestDeviceMock.mockResolvedValueOnce(dev);

    await mgr.connectTrainer();
    expect(cpsPower.started).toBe(true);
    cpsPower.emitValue([0x20, 0x00, 0xdc, 0x00, 0x0a, 0x00, 0x00, 0x04]);
    expect(telemetryEvents[0].powerW).toBe(220);
  });

  it('handles FTMS 0x80 NOT_SUPPORTED fallback (0x11 -> 0x04) and CONTROL_NOT_PERMITTED cooldown', async () => {
    const bikeData = new MockCharacteristic();
    const cp = new MockCharacteristic();
    const resRange = new MockCharacteristic();
    resRange.readImpl = async () => makeRangeBytes(10, 160, 1);

    const dev = new MockDevice('Smart Trainer');
    dev.addService(FTMS_SERVICE_UUID, {
      [INDOOR_BIKE_DATA_UUID]: bikeData,
      [FTMS_CONTROL_POINT_UUID]: cp,
      [SUPPORTED_RESISTANCE_RANGE_UUID]: resRange,
    });
    requestDeviceMock.mockResolvedValueOnce(dev);

    await mgr.connectTrainer();
    cp.writes = [];

    // Trigger simulation grade 5% -> opcode 0x11
    mgr.sendSimulationGrade(5, true);
    await vi.advanceTimersByTimeAsync(120);
    expect(cp.writes[0]?.[0]).toBe(0x11);

    // Trainer rejects 0x11 via indication 0x80 -> should fall back to 0x04 immediately
    cp.writes = [];
    cp.emitValue([0x80, 0x11, FTMS_RESULT_CODES.NOT_SUPPORTED]);
    await vi.advanceTimersByTimeAsync(120);
    expect(cp.writes[0]?.[0]).toBe(0x04);
    expect(cp.writes[0]?.[1]).toBe(85); // ((5+10)/30)*(160-10)+10 = 85

    // Two immediate CONTROL_NOT_PERMITTED indications should re-request control only ONCE (2s cooldown)
    cp.writes = [];
    cp.emitValue([0x80, 0x05, FTMS_RESULT_CODES.CONTROL_NOT_PERMITTED]);
    cp.emitValue([0x80, 0x05, FTMS_RESULT_CODES.CONTROL_NOT_PERMITTED]);
    await Promise.resolve();
    await Promise.resolve();
    expect(cp.writes.filter((w) => w[0] === 0x00)).toHaveLength(1);
    expect(cp.writes.filter((w) => w[0] === 0x07)).toHaveLength(1);
  });

  it('clamps ERG target watts to FTMS Supported Power Range (0x2AD8)', async () => {
    const bikeData = new MockCharacteristic();
    const cp = new MockCharacteristic();
    const pRange = new MockCharacteristic();
    pRange.readImpl = async () => makeRangeBytes(60, 400, 5);

    const dev = new MockDevice('Clamped Trainer');
    dev.addService(FTMS_SERVICE_UUID, {
      [INDOOR_BIKE_DATA_UUID]: bikeData,
      [FTMS_CONTROL_POINT_UUID]: cp,
      [SUPPORTED_POWER_RANGE_UUID]: pRange,
    });
    requestDeviceMock.mockResolvedValueOnce(dev);

    await mgr.connectTrainer();
    expect(trainerStatuses.at(-1)?.supportedPowerRange).toEqual({
      minW: 60,
      maxW: 400,
      incrementW: 5,
    });

    cp.writes = [];
    mgr.sendErgTargetPower(900, true);
    await Promise.resolve();
    const high = new DataView(cp.writes[0].buffer).getInt16(1, true);
    expect(high).toBe(400);

    mgr.sendErgTargetPower(10, true);
    await Promise.resolve();
    const low = new DataView(cp.writes[1].buffer).getInt16(1, true);
    expect(low).toBe(60);
  });

  it('coalesces rapid in-flight writes to latest value and recovers after rejected GATT writes', async () => {
    const bikeData = new MockCharacteristic();
    const cp = new MockCharacteristic();
    const dev = new MockDevice('Busy Trainer');
    dev.addService(FTMS_SERVICE_UUID, {
      [INDOOR_BIKE_DATA_UUID]: bikeData,
      [FTMS_CONTROL_POINT_UUID]: cp,
    });
    requestDeviceMock.mockResolvedValueOnce(dev);

    await mgr.connectTrainer();
    cp.writes = [];

    let rejectFirst!: (err: Error) => void;
    let callIdx = 0;
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    cp.writeImpl = () => {
      callIdx += 1;
      if (callIdx === 1) {
        return new Promise<void>((_, reject) => {
          rejectFirst = reject;
        });
      }
      return Promise.resolve();
    };

    // First write stays in flight; subsequent immediate writes must coalesce to 300W only
    mgr.sendErgTargetPower(150, true);
    mgr.sendErgTargetPower(200, true);
    mgr.sendErgTargetPower(250, true);
    mgr.sendErgTargetPower(300, true);

    rejectFirst(new Error('GATT busy'));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    const sentWatts = cp.writes.map((w) => new DataView(w.buffer).getInt16(1, true));
    expect(sentWatts).toEqual([150, 300]);
    warnSpy.mockRestore();
  });

  it('clears stale trainer/HR telemetry via dropout watchdog exactly once', async () => {
    const bikeData = new MockCharacteristic();
    const cp = new MockCharacteristic();
    const dev = new MockDevice('Watchdog Trainer');
    dev.addService(FTMS_SERVICE_UUID, {
      [INDOOR_BIKE_DATA_UUID]: bikeData,
      [FTMS_CONTROL_POINT_UUID]: cp,
    });
    requestDeviceMock.mockResolvedValueOnce(dev);

    await mgr.connectTrainer();
    bikeData.emitValue(makeIndoorBikePacket({ powerW: 250, cadenceRpm: 92, hr: 155 }));
    telemetryEvents = [];

    await vi.advanceTimersByTimeAsync(5000);
    expect(telemetryEvents).toEqual([{ powerW: 0, cadenceRpm: 0, trainerSpeedKmh: 0 }]);

    await vi.advanceTimersByTimeAsync(2000);
    expect(telemetryEvents).toEqual([
      { powerW: 0, cadenceRpm: 0, trainerSpeedKmh: 0 },
      { heartRateBpm: null },
    ]);

    // No duplicate clears after stale flags set
    await vi.advanceTimersByTimeAsync(5000);
    expect(telemetryEvents).toHaveLength(2);
  });

  it('auto-reconnects trainer and HR strap after unexpected disconnects, and stops on intentional disconnect', async () => {
    const bikeData = new MockCharacteristic();
    const cp = new MockCharacteristic();
    const trainerDev = new MockDevice('Flaky Trainer');
    trainerDev.addService(FTMS_SERVICE_UUID, {
      [INDOOR_BIKE_DATA_UUID]: bikeData,
      [FTMS_CONTROL_POINT_UUID]: cp,
    });

    const hrChar = new MockCharacteristic();
    const hrDev = new MockDevice('Chest Strap');
    hrDev.addService(HRS_SERVICE_UUID, {
      [HEART_RATE_MEASUREMENT_UUID]: hrChar,
    });

    requestDeviceMock.mockResolvedValueOnce(trainerDev).mockResolvedValueOnce(hrDev);
    await mgr.connectTrainer();
    await mgr.connectHeartRateStrap();

    // Dedicated HR connected -> bridged FTMS HR must be ignored
    telemetryEvents = [];
    bikeData.emitValue(makeIndoorBikePacket({ powerW: 190, cadenceRpm: 85, hr: 170 }));
    expect(telemetryEvents[0].heartRateBpm).toBeUndefined();

    // Trainer drops once, reconnect fails on attempt 1, succeeds on attempt 2
    let connectCalls = 0;
    trainerDev.connectImpl = async () => {
      connectCalls += 1;
      if (connectCalls === 1) throw new Error('Still out of range');
    };
    trainerDev.triggerDisconnect();
    expect(trainerStatuses.at(-1)?.connected).toBe(false);

    await vi.advanceTimersByTimeAsync(1600); // attempt 1 fails
    expect(trainerStatuses.at(-1)?.error).toContain('Reconnect failed');

    // Trigger reconnect attempt 2 via another disconnect recovery cycle
    trainerDev.triggerDisconnect();
    await vi.advanceTimersByTimeAsync(3100);
    expect(trainerStatuses.at(-1)?.connected).toBe(true);

    // HR drops -> clears BPM immediately, then reconnects cleanly
    hrDev.triggerDisconnect();
    expect(hrStatuses.at(-1)?.connected).toBe(false);
    expect(telemetryEvents.at(-1)).toEqual({ heartRateBpm: null });
    await vi.advanceTimersByTimeAsync(1600);
    expect(hrStatuses.at(-1)?.connected).toBe(true);

    // Intentional disconnect must NOT trigger reconnect
    const statusCountBefore = trainerStatuses.length;
    mgr.disconnect();
    trainerDev.triggerDisconnect();
    await vi.advanceTimersByTimeAsync(5000);
    expect(trainerStatuses.slice(statusCountBefore).every((s) => !s.connected)).toBe(true);
  });
});
