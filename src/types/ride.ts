export type ControlMode = 'SIM' | 'ERG';

export type ScenicTheme = 'alpine' | 'coastal' | 'kyoto';

export type CameraViewMode = 'chase' | 'pov' | 'side' | 'drone';

export type GhostVisualStyle = 'holoreplay' | 'robopacer';

export type RiderPostureMode = 'cruise' | 'climb' | 'climb-stand' | 'sprint' | 'tuck';

export type RiderStyleId =
  | 'power-climber'
  | 'aero-bullet'
  | 'mountain-spinner'
  | 'pure-sprinter'
  | 'agile-puncheur'
  | 'gc-allrounder';

export type HandGripTarget = 'tops' | 'hoods' | 'aero-hoods' | 'drops';

export interface RiderStyleProfile {
  id: RiderStyleId;
  name: string;
  avatarUrl: string;
  tagline: string;
  badge: string;
  summaryTraits: {
    ankle: string;
    knee: string;
    hip: string;
    torso: string;
    arms: string;
  };
  crankLengthM: number;
  thighLengthM: number;
  shinLengthM: number;
  saddleHeightOffsetM: number;
  hipForeAftOffsetM: number;
  climbHipShiftZ: number;
  tuckHipShiftZ: number;
  pelvicRockScale: number;
  kneeTrackingXOffsetM: number;
  anklingMeanRad: number;
  anklingAmpRad: number;
  anklingPhaseRad: number;
  standAnkleBoostRad: number;
  cruiseTorsoPitchOffsetRad: number;
  climbTorsoPitchOffsetRad: number;
  climbStandTorsoPitchOffsetRad: number;
  sprintTorsoPitchOffsetRad: number;
  tuckTorsoPitchOffsetRad: number;
  shoulderWidthM: number;
  shoulderDropM: number;
  headTuckOffsetY: number;
  headTuckOffsetZ: number;
  elbowPoleY: number;
  elbowFlareX: number;
  climbGrip?: HandGripTarget;
  cruiseGrip: HandGripTarget;
  sprintGrip: HandGripTarget;
  tuckGrip: HandGripTarget;
  climbStandSwayAmpRad: number;
  sprintSwayAmpRad: number;
  standPowerRatio: number;
  cdaModifier: number;
  postureCdaOverrides?: Partial<Record<RiderPostureMode, number>>;
}

export type UnitSystem = 'metric' | 'imperial';

export type GraphicsQuality = 'eco' | 'balanced' | 'ultra';

export type LodAggressiveness = 'off' | 'mild' | 'average' | 'aggressive';

export type ShadowSoftness = 'off' | 'crisp' | 'soft' | 'ultra-soft';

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

export type ClimbCategory = 'cat4' | 'cat3' | 'cat2' | 'cat1' | 'hc';

export interface RouteSegment {
  id: string;
  name: string;
  type: 'sprint' | 'kom';
  climbCategory?: ClimbCategory;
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

export interface RideScreenshot {
  id: string;
  capturedAtIso: string;
  elapsedSec: number;
  label: string;
  dataUrl: string;
  powerW: number;
  speedKmh: number;
  distanceM: number;
}

export interface RideVideoClip {
  id: string;
  capturedAtIso: string;
  startElapsedSec: number;
  durationSec: number;
  label: string;
  mimeType: string;
  extension: 'mp4' | 'webm';
  sizeBytes: number;
  objectUrl: string;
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
  screenshots?: RideScreenshot[];
}

export interface RiderSettings {
  ftpWatts: number;
  maxHrBpm?: number;
  riderWeightKg: number;
  bikeWeightKg: number;
  trainerDifficultyPct: number;
  autoPauseEnabled?: boolean;
  unitSystem?: UnitSystem;
  graphicsQuality?: GraphicsQuality;
  lodAggressiveness?: LodAggressiveness;
  shadowSoftness?: ShadowSoftness;
  stravaAutoUpload?: boolean;
  stravaClientId?: string;
  /** @deprecated Locked to STRAVA_WORKER_ORIGIN; arbitrary user overrides are ignored. */
  stravaProxyUrl?: string;
}

export interface SegmentBestRecord {
  [segmentId: string]: number;
}

export type BikeFrameStyle = 'aero' | 'climber' | 'tron' | 'dual-y';

export type BikeFrameSize = 'XS' | 'S' | 'M' | 'L' | 'XL';

export interface RiderBodyMeasurements {
  heightCm: number;
  inseamCm: number;
  armLengthCm: number;
  frameSize?: BikeFrameSize | 'auto';
}

export type WheelsetStyle = 'deep60' | 'shallow32' | 'trispoke' | 'staggered5056';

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

export type RiderGender = 'male' | 'female';

export interface RiderLoadout {
  bikeId: string;
  wheelsetId: string;
  apparelId: string;
  styleId?: RiderStyleId;
  bodyFit?: RiderBodyMeasurements;
  gender?: RiderGender;
}
