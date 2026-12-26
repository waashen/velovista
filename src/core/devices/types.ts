export interface FtmsControlResponse {
  requestOpCode: number;
  resultCode: number;
}

export interface FtmsPowerRange {
  minW: number;
  maxW: number;
  incrementW: number;
}

export interface FtmsResistanceRange {
  min: number;
  max: number;
  increment: number;
}

export interface SimulationEnvParams {
  crr?: number;
  cw?: number;
  windMps?: number;
}

export interface DeviceTelemetryEvent {
  powerW?: number;
  cadenceRpm?: number;
  trainerSpeedKmh?: number;
  heartRateBpm?: number | null;
}

export interface DeviceSourceStatus {
  connected: boolean;
  deviceName: string | null;
  controlPointReady: boolean;
  protocol: 'FTMS' | 'CPS' | null;
  error?: string | null;
  supportedPowerRange?: FtmsPowerRange | null;
}

export interface DeviceSource {
  readonly id: string;
  connect(): Promise<void>;
  disconnect(): void;
  setErgTargetPower?(watts: number, immediate?: boolean): void;
  setSimulationGrade?(gradePct: number, forceImmediate?: boolean, env?: SimulationEnvParams): void;
}
