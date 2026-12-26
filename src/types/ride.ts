export type ControlMode = 'SIM' | 'ERG';

export type ScenicTheme = 'alpine' | 'coastal' | 'kyoto';

export type CameraViewMode = 'chase' | 'pov' | 'side' | 'drone';

export type GhostVisualStyle = 'holoreplay' | 'robopacer';

export type RiderPostureMode = 'cruise' | 'climb' | 'sprint' | 'tuck';

export type UnitSystem = 'metric' | 'imperial';

export interface RidePauseInterval {
  pausedAtMs: number;
  resumedAtMs: number;
}

export interface RideLap {
  label: string;
  trigger: 'manual' | 'workout' | 'segment';
  startTimestampMs: number;
  endTimestampMs: number;
  startElapsedSec: number;
  endElapsedSec: number;
  startDistanceM: number;
  endDistanceM: number;
  avgPowerW: number;
  maxPowerW: number;
  avgCadenceRpm: number;
  avgHeartRateBpm: number | null;
  kilojoules: number;
}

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
  lat?: number;
  lon?: number;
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
  ergReliefActive?: boolean;
  supportedPowerRange?: { minW: number; maxW: number; incrementW: number } | null;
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
  lat?: number;
  lon?: number;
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
  pauses?: RidePauseInterval[];
  laps?: RideLap[];
  stravaActivityId?: number | null;
}

export interface RiderSettings {
  ftpWatts: number;
  riderWeightKg: number;
  bikeWeightKg: number;
  trainerDifficultyPct: number;
  baseVideoWatts: number;
  unlinkVideoSpeedFromPower?: boolean;
  autoPauseEnabled?: boolean;
  unitSystem?: UnitSystem;
}

export interface SegmentBestRecord {
  [segmentId: string]: number;
}

export type BikeFrameStyle = 'aero' | 'climber' | 'tron' | 'y1rs';

export type WheelsetStyle = 'deep60' | 'shallow32' | 'trispoke' | 'ses45';

export interface BikeCatalogItem {
  id: string;
  name: string;
  tagline: string;
  badge: string;
  frameStyle: BikeFrameStyle;
  primaryHex: number;
  secondaryHex?: number;
  accentHex: number;
  metalness: number;
  roughness: number;
  emissiveIntensity?: number;
  rainbowStripes?: boolean;
  weightKg: number;
  cdaDelta: number;
}

export interface WheelsetCatalogItem {
  id: string;
  name: string;
  tagline: string;
  badge: string;
  wheelStyle: WheelsetStyle;
  rimHex: number;
  decalHex: number;
  spokeHex: number;
  emissiveIntensity: number;
  tireVariant: 'black' | 'tan';
  weightKg: number;
  cdaDelta: number;
  crr: number;
}

export interface ApparelCatalogItem {
  id: string;
  name: string;
  tagline: string;
  badge: string;
  jerseyHex: number;
  stripeHex: number;
  gussetHex?: number;
  bibHex: number;
  helmetHex: number;
  sockHex: number;
  shoeHex: number;
  visorHex: number;
  rainbowBands?: boolean;
}

export interface RiderLoadout {
  bikeId: string;
  wheelsetId: string;
  apparelId: string;
}
