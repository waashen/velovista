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
  type CrankRevState,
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
} from './ftmsProtocol';
import type {
  FtmsPowerRange,
  FtmsResistanceRange,
  SimulationEnvParams,
} from '../core/devices/types';
import { clamp } from '../utils/math';

export interface BluetoothTelemetryPayload {
  powerW?: number;
  cadenceRpm?: number;
  trainerSpeedKmh?: number;
  heartRateBpm?: number | null;
}

export interface TrainerStatusPayload {
  connected: boolean;
  deviceName: string | null;
  controlPointReady: boolean;
  protocol: 'FTMS' | 'CPS' | null;
  error?: string | null;
  supportedPowerRange?: FtmsPowerRange | null;
}

export interface HrStatusPayload {
  connected: boolean;
  deviceName: string | null;
  error?: string | null;
}

const TRAINER_STALE_MS = 4000;
const HR_STALE_MS = 6000;
const MIN_DISPATCH_SPACING_MS = 80;

export class TrainerBluetoothManager {
  private trainerDevice: BluetoothDevice | null = null;
  private hrDevice: BluetoothDevice | null = null;
  private hrConnected = false;
  private controlPointChar: BluetoothRemoteGATTCharacteristic | null = null;
  private writeInFlight = false;
  private latestControlWrite: { payload: Uint8Array; label: string } | null = null;
  private crankState: CrankRevState | undefined = undefined;
  private lastSentGrade: number | null = null;
  private lastSentGradeAt = 0;
  private lastSentPower: number | null = null;
  private lastSentPowerAt = 0;
  private lastControlReRequestAt = 0;
  private simFallbackActive = false;
  private supportedPowerRange: FtmsPowerRange | null = null;
  private supportedResistanceRange: FtmsResistanceRange | null = null;
  private pendingErgTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingSimTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private hrReconnectAttempts = 0;
  private intentionalDisconnect = false;
  private lastTrainerDataAt = 0;
  private lastHrDataAt = 0;
  private trainerStaleCleared = true;
  private hrStaleCleared = true;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;

  private onTelemetry: (data: BluetoothTelemetryPayload) => void;
  private onTrainerStatus: (status: TrainerStatusPayload) => void;
  private onHrStatus: (status: HrStatusPayload) => void;

  constructor(callbacks: {
    onTelemetry: (data: BluetoothTelemetryPayload) => void;
    onTrainerStatus: (status: TrainerStatusPayload) => void;
    onHrStatus: (status: HrStatusPayload) => void;
  }) {
    this.onTelemetry = callbacks.onTelemetry;
    this.onTrainerStatus = callbacks.onTrainerStatus;
    this.onHrStatus = callbacks.onHrStatus;
  }

  static isSupported(): boolean {
    return typeof navigator !== 'undefined' && Boolean(navigator.bluetooth);
  }

  private ensureWatchdog(): void {
    if (this.watchdogTimer) return;
    this.watchdogTimer = setInterval(() => {
      const now = Date.now();
      if (
        this.trainerDevice &&
        this.lastTrainerDataAt > 0 &&
        !this.trainerStaleCleared &&
        now - this.lastTrainerDataAt > TRAINER_STALE_MS
      ) {
        this.trainerStaleCleared = true;
        this.onTelemetry({ powerW: 0, cadenceRpm: 0, trainerSpeedKmh: 0 });
      }
      if (
        this.lastHrDataAt > 0 &&
        !this.hrStaleCleared &&
        now - this.lastHrDataAt > HR_STALE_MS
      ) {
        this.hrStaleCleared = true;
        this.onTelemetry({ heartRateBpm: null });
      }
    }, 1000);
  }

  private stopWatchdog(): void {
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private async writeCharacteristicNow(payload: Uint8Array, label: string): Promise<boolean> {
    if (!this.controlPointChar) return false;
    try {
      const buf = new Uint8Array(payload).buffer;
      if (this.controlPointChar.writeValueWithResponse) {
        await this.controlPointChar.writeValueWithResponse(buf);
      } else {
        await this.controlPointChar.writeValue(buf);
      }
      return true;
    } catch (err) {
      console.warn(`[FTMS] Failed write (${label}):`, err);
      if (label === 'simulation' && !this.simFallbackActive) {
        this.simFallbackActive = true;
      }
      return false;
    }
  }

  private async drainLatestControlWrite(): Promise<void> {
    if (this.writeInFlight || !this.controlPointChar) return;
    this.writeInFlight = true;
    try {
      while (this.latestControlWrite && this.controlPointChar) {
        const next = this.latestControlWrite;
        this.latestControlWrite = null;
        await this.writeCharacteristicNow(next.payload, next.label);
      }
    } finally {
      this.writeInFlight = false;
    }
  }

  private scheduleLatestControlWrite(payload: Uint8Array, label: string): void {
    if (!this.controlPointChar) return;
    this.latestControlWrite = { payload, label };
    void this.drainLatestControlWrite();
  }

  private handleControlPointIndication(view: DataView): void {
    const resp = parseFtmsControlPointResponse(view);
    if (!resp) return;
    if (resp.resultCode === FTMS_RESULT_CODES.SUCCESS) return;

    if (
      resp.requestOpCode === 0x11 &&
      (resp.resultCode === FTMS_RESULT_CODES.NOT_SUPPORTED ||
        resp.resultCode === FTMS_RESULT_CODES.OPERATION_FAILED) &&
      !this.simFallbackActive
    ) {
      this.simFallbackActive = true;
      if (this.lastSentGrade !== null) {
        this.sendSimulationGrade(this.lastSentGrade, true);
      }
      return;
    }

    if (resp.resultCode === FTMS_RESULT_CODES.CONTROL_NOT_PERMITTED) {
      const now = Date.now();
      if (now - this.lastControlReRequestAt > 2000) {
        this.lastControlReRequestAt = now;
        void this.writeCharacteristicNow(encodeRequestControl(), 'requestControl')
          .then(() => this.writeCharacteristicNow(encodeStartOrResume(), 'startOrResume'));
      }
    }
  }

  async connectTrainer(): Promise<void> {
    if (!TrainerBluetoothManager.isSupported() || !navigator.bluetooth) {
      throw new Error(
        'Web Bluetooth is not available in this browser. Open VeloVista in Chrome or Edge on desktop.',
      );
    }

    this.intentionalDisconnect = false;
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [FTMS_SERVICE_UUID] }, { services: [CPS_SERVICE_UUID] }],
      optionalServices: [FTMS_SERVICE_UUID, CPS_SERVICE_UUID, 0x1816, HRS_SERVICE_UUID],
    });

    this.trainerDevice = device;
    device.removeEventListener('gattserverdisconnected', this.handleTrainerDisconnected);
    device.addEventListener('gattserverdisconnected', this.handleTrainerDisconnected);

    await this.setupTrainerGatt(device);
  }

  private handleTrainerDisconnected = () => {
    this.controlPointChar = null;
    this.latestControlWrite = null;
    this.trainerStaleCleared = true;
    if (this.intentionalDisconnect) {
      this.onTrainerStatus({
        connected: false,
        deviceName: null,
        controlPointReady: false,
        protocol: null,
      });
      return;
    }

    this.onTrainerStatus({
      connected: false,
      deviceName: this.trainerDevice?.name ?? 'Smart Trainer',
      controlPointReady: false,
      protocol: null,
      error: 'Trainer disconnected — attempting to reconnect…',
    });

    if (this.trainerDevice && this.reconnectAttempts < 3) {
      this.reconnectAttempts += 1;
      setTimeout(() => {
        if (this.trainerDevice && !this.intentionalDisconnect) {
          this.setupTrainerGatt(this.trainerDevice).catch(() => {
            this.onTrainerStatus({
              connected: false,
              deviceName: null,
              controlPointReady: false,
              protocol: null,
              error: 'Reconnect failed. Click Pair Trainer to reconnect.',
            });
          });
        }
      }, 1500 * this.reconnectAttempts);
    }
  };

  private async setupTrainerGatt(device: BluetoothDevice): Promise<void> {
    if (!device.gatt) {
      throw new Error('Selected device does not expose GATT services.');
    }

    const server = await device.gatt.connect();
    this.reconnectAttempts = 0;
    this.simFallbackActive = false;
    this.supportedPowerRange = null;
    this.supportedResistanceRange = null;
    this.lastSentGrade = null;
    this.lastSentPower = null;
    this.crankState = undefined;

    let protocol: 'FTMS' | 'CPS' | null = null;
    let ftmsDataActive = false;
    let controlPointReady = false;

    // 1. Try FTMS (0x1826)
    try {
      const ftms = await server.getPrimaryService(FTMS_SERVICE_UUID);
      protocol = 'FTMS';

      // Best-effort read of supported power & resistance ranges
      try {
        const powerRangeChar = await ftms.getCharacteristic(SUPPORTED_POWER_RANGE_UUID);
        const rangeVal = await powerRangeChar.readValue();
        this.supportedPowerRange = parseSupportedPowerRange(rangeVal);
      } catch {
        // Optional characteristic
      }
      try {
        const resRangeChar = await ftms.getCharacteristic(SUPPORTED_RESISTANCE_RANGE_UUID);
        const rangeVal = await resRangeChar.readValue();
        this.supportedResistanceRange = parseSupportedResistanceRange(rangeVal);
      } catch {
        // Optional characteristic
      }

      try {
        const bikeData = await ftms.getCharacteristic(INDOOR_BIKE_DATA_UUID);
        await bikeData.startNotifications();
        ftmsDataActive = true;
        bikeData.addEventListener('characteristicvaluechanged', (ev: Event) => {
          const target = ev.target as BluetoothRemoteGATTCharacteristic;
          if (!target.value) return;
          const parsed = parseIndoorBikeData(target.value);
          this.lastTrainerDataAt = Date.now();
          this.trainerStaleCleared = false;
          const payload: BluetoothTelemetryPayload = {
            powerW: parsed.powerW,
            cadenceRpm: parsed.cadenceRpm,
            trainerSpeedKmh: parsed.speedKmh,
          };
          if (!this.hrConnected && parsed.heartRateBpm !== undefined) {
            payload.heartRateBpm = parsed.heartRateBpm;
            this.lastHrDataAt = Date.now();
            this.hrStaleCleared = false;
          }
          this.onTelemetry(payload);
        });
      } catch (err) {
        console.warn('[FTMS] Indoor Bike Data unavailable:', err);
      }

      try {
        const cp = await ftms.getCharacteristic(FTMS_CONTROL_POINT_UUID);
        this.controlPointChar = cp;
        cp.addEventListener('characteristicvaluechanged', (ev: Event) => {
          const target = ev.target as BluetoothRemoteGATTCharacteristic;
          if (!target.value) return;
          this.handleControlPointIndication(target.value);
        });
        await cp.startNotifications();
        await this.writeCharacteristicNow(encodeRequestControl(), 'requestControl');
        await this.writeCharacteristicNow(encodeStartOrResume(), 'startOrResume');
        controlPointReady = true;
      } catch (err) {
        console.warn('[FTMS] Control point unavailable:', err);
      }
    } catch {
      // Fallback to CPS
    }

    // 2. Subscribe to CPS (0x1818) ONLY when FTMS Indoor Bike Data is unavailable
    // to prevent competing crank-rev cadence updates from overwriting FTMS cadence.
    if (!ftmsDataActive) {
      try {
        const cps = await server.getPrimaryService(CPS_SERVICE_UUID);
        if (!protocol) protocol = 'CPS';
        const powerChar = await cps.getCharacteristic(CYCLING_POWER_MEASUREMENT_UUID);
        await powerChar.startNotifications();
        powerChar.addEventListener('characteristicvaluechanged', (ev: Event) => {
          const target = ev.target as BluetoothRemoteGATTCharacteristic;
          if (!target.value) return;
          const parsed = parseCyclingPowerMeasurement(target.value, this.crankState);
          this.crankState = parsed.crankState;
          this.lastTrainerDataAt = Date.now();
          this.trainerStaleCleared = false;
          this.onTelemetry({
            powerW: parsed.powerW,
            cadenceRpm: parsed.cadenceRpm,
          });
        });
      } catch {
        // CPS not present or not needed
      }
    }

    if (!protocol) {
      throw new Error('Trainer does not expose FTMS (0x1826) or Cycling Power (0x1818).');
    }

    this.ensureWatchdog();
    this.onTrainerStatus({
      connected: true,
      deviceName: device.name || 'Smart Trainer',
      controlPointReady,
      protocol,
      error: null,
      supportedPowerRange: this.supportedPowerRange,
    });
  }

  private handleHrDisconnected = () => {
    this.hrConnected = false;
    this.hrStaleCleared = true;
    this.onTelemetry({ heartRateBpm: null });
    if (this.intentionalDisconnect) {
      this.onHrStatus({ connected: false, deviceName: null });
      return;
    }

    this.onHrStatus({
      connected: false,
      deviceName: this.hrDevice?.name ?? 'HR Monitor',
      error: 'HR strap disconnected — reconnecting…',
    });

    if (this.hrDevice && this.hrReconnectAttempts < 3) {
      this.hrReconnectAttempts += 1;
      setTimeout(() => {
        if (this.hrDevice && !this.intentionalDisconnect) {
          this.setupHrGatt(this.hrDevice).catch(() => {
            this.onHrStatus({
              connected: false,
              deviceName: null,
              error: 'HR reconnect failed. Click Pair HR Strap to reconnect.',
            });
          });
        }
      }, 1500 * this.hrReconnectAttempts);
    }
  };

  private async setupHrGatt(device: BluetoothDevice): Promise<void> {
    if (!device.gatt) {
      throw new Error('Heart rate strap does not expose GATT.');
    }
    const server = await device.gatt.connect();
    const hrs = await server.getPrimaryService(HRS_SERVICE_UUID);
    const hrChar = await hrs.getCharacteristic(HEART_RATE_MEASUREMENT_UUID);
    await hrChar.startNotifications();
    this.hrReconnectAttempts = 0;
    this.hrConnected = true;
    hrChar.addEventListener('characteristicvaluechanged', (ev: Event) => {
      const target = ev.target as BluetoothRemoteGATTCharacteristic;
      if (!target.value) return;
      const bpm = parseHeartRateMeasurement(target.value);
      if (bpm !== null) {
        this.lastHrDataAt = Date.now();
        this.hrStaleCleared = false;
        this.onTelemetry({ heartRateBpm: bpm });
      }
    });

    this.ensureWatchdog();
    this.onHrStatus({
      connected: true,
      deviceName: device.name || 'HR Monitor',
      error: null,
    });
  }

  async connectHeartRateStrap(): Promise<void> {
    if (!TrainerBluetoothManager.isSupported() || !navigator.bluetooth) {
      throw new Error('Web Bluetooth is not available in this browser.');
    }

    this.intentionalDisconnect = false;
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [HRS_SERVICE_UUID] }],
    });
    this.hrDevice = device;
    device.removeEventListener('gattserverdisconnected', this.handleHrDisconnected);
    device.addEventListener('gattserverdisconnected', this.handleHrDisconnected);
    await this.setupHrGatt(device);
  }

  sendErgTargetPower(watts: number, immediate = false): void {
    if (!this.controlPointChar) return;
    const minW = this.supportedPowerRange?.minW ?? 25;
    const maxW = this.supportedPowerRange?.maxW ?? 1500;
    const rounded = Math.round(clamp(watts, minW, maxW));
    if (this.lastSentPower === rounded && !immediate) return;

    const flush = () => {
      this.pendingErgTimer = null;
      this.lastSentPower = rounded;
      this.lastSentPowerAt = Date.now();
      this.lastSentGrade = null;
      this.scheduleLatestControlWrite(encodeTargetPower(rounded), 'targetPower');
    };

    if (this.pendingErgTimer) clearTimeout(this.pendingErgTimer);
    if (immediate) {
      flush();
      return;
    }

    const elapsed = Date.now() - this.lastSentPowerAt;
    if (elapsed >= MIN_DISPATCH_SPACING_MS) {
      flush();
    } else {
      this.pendingErgTimer = setTimeout(flush, MIN_DISPATCH_SPACING_MS - elapsed);
    }
  }

  sendSimulationGrade(
    gradePct: number,
    forceImmediate = false,
    env?: SimulationEnvParams,
  ): void {
    if (!this.controlPointChar) return;
    const now = Date.now();

    const flush = () => {
      this.pendingSimTimer = null;
      this.lastSentGrade = gradePct;
      this.lastSentGradeAt = Date.now();
      this.lastSentPower = null;
      if (this.simFallbackActive) {
        const minR = this.supportedResistanceRange?.min ?? 15;
        const maxR = this.supportedResistanceRange?.max ?? 190;
        const level = Math.round(((gradePct + 10) / 30) * (maxR - minR) + minR);
        this.scheduleLatestControlWrite(
          encodeTargetResistanceLevel(level),
          'resistanceFallback',
        );
      } else {
        this.scheduleLatestControlWrite(
          encodeSimulationParams({
            gradePct,
            crr: env?.crr,
            cw: env?.cw,
            windMps: env?.windMps,
          }),
          'simulation',
        );
      }
    };

    if (forceImmediate) {
      if (this.pendingSimTimer) clearTimeout(this.pendingSimTimer);
      const elapsed = now - this.lastSentGradeAt;
      if (elapsed >= MIN_DISPATCH_SPACING_MS) {
        flush();
      } else {
        this.pendingSimTimer = setTimeout(flush, MIN_DISPATCH_SPACING_MS - elapsed);
      }
      return;
    }

    if (
      this.lastSentGrade !== null &&
      Math.abs(gradePct - this.lastSentGrade) < 0.12
    ) {
      return;
    }

    if (now - this.lastSentGradeAt < 450) {
      return;
    }

    flush();
  }

  disconnect(): void {
    this.intentionalDisconnect = true;
    this.stopWatchdog();
    if (this.pendingErgTimer) clearTimeout(this.pendingErgTimer);
    if (this.pendingSimTimer) clearTimeout(this.pendingSimTimer);
    this.pendingErgTimer = null;
    this.pendingSimTimer = null;
    this.latestControlWrite = null;
    if (this.trainerDevice?.gatt?.connected) {
      this.trainerDevice.gatt.disconnect();
    }
    if (this.hrDevice?.gatt?.connected) {
      this.hrDevice.gatt.disconnect();
    }
    this.trainerDevice = null;
    this.hrDevice = null;
    this.hrConnected = false;
    this.controlPointChar = null;
    this.onTrainerStatus({
      connected: false,
      deviceName: null,
      controlPointReady: false,
      protocol: null,
      error: null,
      supportedPowerRange: null,
    });
    this.onHrStatus({ connected: false, deviceName: null });
  }
}
