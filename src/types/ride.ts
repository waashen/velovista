export type ControlMode = 'SIM' | 'ERG';

export type ScenicTheme = 'alpine' | 'coastal' | 'kyoto';

export type CameraViewMode = 'chase' | 'pov' | 'side' | 'drone';

export type GhostVisualStyle = 'holoreplay' | 'robopacer';

export type VideoSourceConfig =
  | {
      kind: 'procedural';
      theme: ScenicTheme;
    }
  | {
      kind: 'local';
      objectUrl: string;
      fileName: string;
    }
  | {
      kind: 'youtube';
      videoId: string;
      title?: string;
    };

export interface RoutePoint {
  distanceM: number;
  elevationM: number;
  gradePct: number;
}

export interface RouteSegment {
  id: string;
  name: string;
  type: 'sprint' | 'kom';
  startM: number;
  endM: number;
  bestSeconds?: number;
}

export interface RouteDefinition {
  id: string;
  name: string;
  subtitle: string;
  theme: ScenicTheme;
  distanceM: number;
  elevationGainM: number;
  maxGradePct: number;
  points: RoutePoint[];
  segments: RouteSegment[];
  isCustomGpx?: boolean;
}

export interface WorkoutBlock {
  label: string;
  durationSec: number;
  ftpFactor: number;
}

export interface WorkoutDefinition {
  id: string;
  name: string;
  description: string;
  totalSec: number;
  blocks: WorkoutBlock[];
}

export interface TrainerTelemetry {
  powerW: number;
  cadenceRpm: number;
  trainerSpeedKmh: number;
  heartRateBpm: number | null;
  connected: boolean;
  deviceName: string | null;
  hrConnected: boolean;
  hrDeviceName: string | null;
  simModeActive: boolean;
  controlPointReady: boolean;
  lastError: string | null;
  protocol: 'FTMS' | 'CPS' | null;
}

export interface RideSample {
  timestampMs: number;
  elapsedSec: number;
  distanceM: number;
  elevationM: number;
  speedKmh: number;
  powerW: number;
  cadenceRpm: number;
  heartRateBpm: number | null;
}

export interface RideSummary {
  id: string;
  routeId: string;
  routeName: string;
  startedAtIso: string;
  endedAtIso: string;
  durationSec: number;
  distanceM: number;
  elevationGainM: number;
  avgPowerW: number;
  maxPowerW: number;
  avgSpeedKmh: number;
  avgCadenceRpm: number;
  avgHeartRateBpm: number | null;
  kilojoules: number;
  xpEarned: number;
  segmentsCompleted: number;
  samples: RideSample[];
}

export interface RiderSettings {
  ftpWatts: number;
  riderWeightKg: number;
  bikeWeightKg: number;
  trainerDifficultyPct: number;
  baseVideoWatts: number;
}

export interface SegmentBestRecord {
  [segmentId: string]: number;
}
