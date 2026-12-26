import {
  CPS_SERVICE_UUID,
  CYCLING_POWER_MEASUREMENT_UUID,
  FTMS_CONTROL_POINT_UUID,
  FTMS_SERVICE_UUID,
  HEART_RATE_MEASUREMENT_UUID,
  HRS_SERVICE_UUID,
  INDOOR_BIKE_DATA_UUID,
  type CrankRevState,
  encodeRequestControl,
  encodeSimulationParams,
  encodeStartOrResume,
  encodeTargetPower,
  encodeTargetResistanceLevel,
  parseCyclingPowerMeasurement,
  parseHeartRateMeasurement,
  parseIndoorBikeData,
} from './ftmsProtocol';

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
}

export interface HrStatusPayload {
  connected: boolean;
  deviceName: string | null;
  error?: string | null;
}

export class TrainerBluetoothManager {
  private trainerDevice: BluetoothDevice | null = null;
  private hrDevice: BluetoothDevice | null = null;
  private controlPointChar: BluetoothRemoteGATTCharacteristic | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  private crankState: CrankRevState | undefined = undefined;
  private lastSentGrade: number | null = null;
  private lastSentGradeAt = 0;
  private lastSentPower: number | null = null;
  private simFallbackActive = false;
  private pendingShiftTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private intentionalDisconnect = false;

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

  private enqueueWrite(payload: Uint8Array, label: string): Promise<boolean> {
    if (!this.controlPointChar) return Promise.resolve(false);
    let ok = false;
    this.writeChain = this.writeChain
      .then(async () => {
        if (!this.controlPointChar) return;
        const buf = new Uint8Array(payload).buffer;
        if (this.controlPointChar.writeValueWithResponse) {
          await this.controlPointChar.writeValueWithResponse(buf);
        } else {
          await this.controlPointChar.writeValue(buf);
        }
        ok = true;
      })
      .catch((err) => {
        console.warn(`[FTMS] Failed write (${label}):`, err);
        if (label === 'simulation' && !this.simFallbackActive) {
          this.simFallbackActive = true;
        }
      });
    return this.writeChain.then(() => ok);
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
    device.addEventListener('gattserverdisconnected', this.handleTrainerDisconnected);

    await this.setupTrainerGatt(device);
  }

  private handleTrainerDisconnected = () => {
    this.controlPointChar = null;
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
    this.lastSentGrade = null;
    this.lastSentPower = null;

    let protocol: 'FTMS' | 'CPS' | null = null;
    let controlPointReady = false;

    // 1. Try FTMS (0x1826)
    try {
      const ftms = await server.getPrimaryService(FTMS_SERVICE_UUID);
      protocol = 'FTMS';

      try {
        const bikeData = await ftms.getCharacteristic(INDOOR_BIKE_DATA_UUID);
        await bikeData.startNotifications();
        bikeData.addEventListener('characteristicvaluechanged', (ev: Event) => {
          const target = ev.target as BluetoothRemoteGATTCharacteristic;
          if (!target.value) return;
          const parsed = parseIndoorBikeData(target.value);
          this.onTelemetry({
            powerW: parsed.powerW,
            cadenceRpm: parsed.cadenceRpm,
            trainerSpeedKmh: parsed.speedKmh,
          });
        });
      } catch (err) {
        console.warn('[FTMS] Indoor Bike Data unavailable:', err);
      }

      try {
        const cp = await ftms.getCharacteristic(FTMS_CONTROL_POINT_UUID);
        this.controlPointChar = cp;
        await cp.startNotifications();
        await this.enqueueWrite(encodeRequestControl(), 'requestControl');
        await this.enqueueWrite(encodeStartOrResume(), 'startOrResume');
        controlPointReady = true;
      } catch (err) {
        console.warn('[FTMS] Control point unavailable:', err);
      }
    } catch {
      // Fallback to CPS
    }

    // 2. Fallback or supplement with Cycling Power Service (0x1818)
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
        this.onTelemetry({
          powerW: parsed.powerW,
          cadenceRpm: parsed.cadenceRpm,
        });
      });
    } catch {
      // CPS not present or not needed
    }

    if (!protocol) {
      throw new Error('Trainer does not expose FTMS (0x1826) or Cycling Power (0x1818).');
    }

    this.onTrainerStatus({
      connected: true,
      deviceName: device.name || 'Smart Trainer',
      controlPointReady,
      protocol,
      error: null,
    });
  }

  async connectHeartRateStrap(): Promise<void> {
    if (!TrainerBluetoothManager.isSupported() || !navigator.bluetooth) {
      throw new Error('Web Bluetooth is not available in this browser.');
    }

    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [HRS_SERVICE_UUID] }],
    });
    this.hrDevice = device;
    device.addEventListener('gattserverdisconnected', () => {
      this.onHrStatus({ connected: false, deviceName: null });
      this.onTelemetry({ heartRateBpm: null });
    });

    if (!device.gatt) {
      throw new Error('Heart rate strap does not expose GATT.');
    }
    const server = await device.gatt.connect();
    const hrs = await server.getPrimaryService(HRS_SERVICE_UUID);
    const hrChar = await hrs.getCharacteristic(HEART_RATE_MEASUREMENT_UUID);
    await hrChar.startNotifications();
    hrChar.addEventListener('characteristicvaluechanged', (ev: Event) => {
      const target = ev.target as BluetoothRemoteGATTCharacteristic;
      if (!target.value) return;
      const bpm = parseHeartRateMeasurement(target.value);
      if (bpm !== null) {
        this.onTelemetry({ heartRateBpm: bpm });
      }
    });

    this.onHrStatus({
      connected: true,
      deviceName: device.name || 'HR Monitor',
      error: null,
    });
  }

  sendErgTargetPower(watts: number, immediate = false): void {
    const rounded = Math.round(watts);
    if (!this.controlPointChar) return;
    if (this.lastSentPower === rounded && !immediate) return;

    const flush = () => {
      this.lastSentPower = rounded;
      this.lastSentGrade = null;
      void this.enqueueWrite(encodeTargetPower(rounded), 'targetPower');
    };

    if (this.pendingShiftTimer) clearTimeout(this.pendingShiftTimer);
    if (immediate) {
      flush();
    } else {
      this.pendingShiftTimer = setTimeout(flush, 120);
    }
  }

  sendSimulationGrade(gradePct: number, forceImmediate = false): void {
    if (!this.controlPointChar) return;
    const now = Date.now();

    const flush = () => {
      this.lastSentGrade = gradePct;
      this.lastSentGradeAt = Date.now();
      this.lastSentPower = null;
      if (this.simFallbackActive) {
        // Map [-10, 20]% grade to [15, 190] tenths resistance fallback
        const level = Math.round(((gradePct + 10) / 30) * 175 + 15);
        void this.enqueueWrite(encodeTargetResistanceLevel(level), 'resistanceFallback');
      } else {
        void this.enqueueWrite(encodeSimulationParams({ gradePct }), 'simulation');
      }
    };

    if (forceImmediate) {
      if (this.pendingShiftTimer) clearTimeout(this.pendingShiftTimer);
      this.pendingShiftTimer = setTimeout(flush, 120);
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
    if (this.pendingShiftTimer) clearTimeout(this.pendingShiftTimer);
    if (this.trainerDevice?.gatt?.connected) {
      this.trainerDevice.gatt.disconnect();
    }
    if (this.hrDevice?.gatt?.connected) {
      this.hrDevice.gatt.disconnect();
    }
    this.trainerDevice = null;
    this.hrDevice = null;
    this.controlPointChar = null;
    this.onTrainerStatus({
      connected: false,
      deviceName: null,
      controlPointReady: false,
      protocol: null,
      error: null,
    });
    this.onHrStatus({ connected: false, deviceName: null });
  }
}
