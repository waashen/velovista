import type * as THREE from 'three';
import type {
  ApparelCatalogItem,
  BikeCatalogItem,
  GhostVisualStyle,
  RiderBodyMeasurements,
  RiderGender,
  RiderStyleProfile,
  WheelsetCatalogItem,
} from '../../types/ride';
import type { RiderPose } from '../../core/dynamics/riderPose';
import type { LoadedGlbCharacter } from './glbCharacterLoader';
import type { GlbMappingReport } from './humanoidBoneDriver';

export type RiderPosturePreset = 'auto' | 'cruise' | 'climb' | 'climb-stand' | 'sprint' | 'tuck' | 'offbike';

export interface CyclistRigUpdateState {
  crankAngle: number;
  wheelAngle: number;
  cadenceRpm: number;
  powerW: number;
  ftpW: number;
  gradePct: number;
  leanRad: number;
  drafting: boolean;
  elapsedTime: number;
  posture?: RiderPosturePreset;
}

export interface CyclistApparelGroups {
  root: THREE.Group;
  jersey: THREE.Group;
  shorts: THREE.Group;
  socks: THREE.Group;
  shoes: THREE.Group;
  gloves: THREE.Group;
  helmet: THREE.Group;
  eyewear: THREE.Group;
}

export interface CyclistRig3D {
  root: THREE.Group;
  headAnchor: THREE.Object3D;
  body?: THREE.Group;
  apparel?: CyclistApparelGroups;
  update(dt: number, state: CyclistRigUpdateState): void;
  getLastPose?: () => RiderPose | null;
  setGlbCharacter?: (
    character: LoadedGlbCharacter | null,
    hideProceduralApparel?: boolean,
    disposePrevious?: boolean,
  ) => void;
  getGlbReport?: () => GlbMappingReport | null;
  exportCharacterGlb?: (includeApparel?: boolean) => Promise<ArrayBuffer>;
  dispose(): void;
}

export interface CreateCyclistRigOptions {
  role: 'player' | 'ghost' | 'ambient';
  ghostStyle?: GhostVisualStyle;
  jerseyColor?: number;
  accentColor?: number;
  bibColor?: number;
  bike?: BikeCatalogItem;
  wheelset?: WheelsetCatalogItem;
  apparel?: ApparelCatalogItem;
  style?: RiderStyleProfile;
  bodyFit?: RiderBodyMeasurements;
  gender?: RiderGender;
}

export interface CyclistMaterials {
  isHolo: boolean;
  isRobo: boolean;
  castShadow: boolean;
  holoMaterials: THREE.ShaderMaterial[];
  trackMat: <T extends THREE.Material>(m: T) => T;
  frameMat: THREE.Material;
  frameAccentMat: THREE.Material;
  rearCarbonMat: THREE.Material;
  tireMat: THREE.Material;
  rimMat: THREE.Material;
  rimAccentMat: THREE.MeshStandardMaterial;
  spokeMat: THREE.Material;
  darkPartMat: THREE.Material;
  jerseyMat: THREE.Material;
  jerseyVertexMat: THREE.Material;
  bibMat: THREE.Material;
  bibVertexMat: THREE.Material;
  skinMat: THREE.Material;
  sculptedSkinMat: THREE.Material;
  headSkinMat: THREE.Material;
  sockMat: THREE.Material;
  sockVertexMat: THREE.Material;
  stripeMat: THREE.Material;
  shoeMat: THREE.Material;
  helmetMat: THREE.Material;
  visorMat: THREE.MeshStandardMaterial;
  tailLightMat: THREE.MeshStandardMaterial;
}

export const UCI_RAINBOW_COLORS = [0x0066cc, 0xef4444, 0x111827, 0xfacc15, 0x16a34a] as const;
