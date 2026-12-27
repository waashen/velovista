import type { HandGripTarget, RiderPostureMode, RiderStyleId } from '../../types/ride';

export type ProCyclistId =
  | 'tadej-pogacar'
  | 'remco-evenepoel'
  | 'isaac-del-toro'
  | 'paul-seixas'
  | 'tom-pidcock'
  | 'jasper-philipsen'
  | 'jonas-vingegaard';

export type ProCameraView = 'side' | 'front' | 'rear' | 'overhead' | 'three-quarter';

export interface ProVideoEntry {
  videoId: string;
  url: string;
  title: string;
  channel: string;
  postureTags: RiderPostureMode[];
  cameraViews: ProCameraView[];
  visuallyInspected: boolean;
  keyObservation: string;
}

export interface ProPostureJointRangesDeg {
  torsoBackDeg: [number, number];
  elbowDeg: [number, number];
  hipClosedTdcDeg: [number, number];
  kneeBdcDeg: [number, number];
  ankleFootPitchBdcDeg: [number, number];
  cervicalExtensionDeg: [number, number];
}

export interface ProPostureKinematicParams {
  torsoPitchOffsetRad: number;
  hipForeAftOffsetM: number;
  pelvicRockScale: number;
  elbowFlareX: number;
  elbowPoleY: number;
  shoulderDropM: number;
  headTuckOffsetY: number;
  headTuckOffsetZ: number;
  bikeSwayAmpRad: number;
  anklingMeanRad: number;
  anklingAmpRad: number;
  cdaMultiplier: number;
}

export interface ProPosturePatternDetails {
  ankle: string;
  kneeTracking: string;
  hipPelvis: string;
  spineTorso: string;
  shoulderClavicle: string;
  headNeck: string;
  armsElbows: string;
  bikeSway: string;
}

export interface ProPosturePattern {
  summary: string;
  confidence: 'high' | 'medium' | 'low';
  handGrip: HandGripTarget;
  gripPattern: string;
  jointAnglesDeg: ProPostureJointRangesDeg;
  patterns: ProPosturePatternDetails;
  kinematicParameters: ProPostureKinematicParams;
  supportingVideoIds: string[];
}

export interface ProAnthropometry {
  heightCm: number;
  weightKg: number;
  crankLengthMm: number;
  thighLengthM: number;
  shinLengthM: number;
  shoulderWidthM: number;
}

export interface ProStudyCorpus {
  targetVideos: number;
  videosCataloged: number;
  visuallyInspectedCount: number;
  visualInspectionNote: string;
  videos: ProVideoEntry[];
}

export interface ProCyclistPostureDataset {
  id: ProCyclistId;
  name: string;
  archetypeId: RiderStyleId;
  studyDate: string;
  anthropometry: ProAnthropometry;
  studyCorpus: ProStudyCorpus;
  postures: Record<RiderPostureMode, ProPosturePattern>;
  signatureBiomechanics: string[];
  sources: string[];
}
