import type { ProCyclistId, ProCyclistPostureDataset } from './types';
import tadejPogacarJson from './tadej-pogacar.json';
import remcoEvenepoelJson from './remco-evenepoel.json';
import isaacDelToroJson from './isaac-del-toro.json';
import paulSeixasJson from './paul-seixas.json';
import tomPidcockJson from './tom-pidcock.json';
import jasperPhilipsenJson from './jasper-philipsen.json';
import jonasVingegaardJson from './jonas-vingegaard.json';

export type {
  ProAnthropometry,
  ProCameraView,
  ProCyclistId,
  ProCyclistPostureDataset,
  ProPostureJointRangesDeg,
  ProPostureKinematicParams,
  ProPosturePattern,
  ProPosturePatternDetails,
  ProStudyCorpus,
  ProVideoEntry,
} from './types';

export const PRO_POSTURE_PROFILES: readonly ProCyclistPostureDataset[] = [
  tadejPogacarJson as unknown as ProCyclistPostureDataset,
  remcoEvenepoelJson as unknown as ProCyclistPostureDataset,
  isaacDelToroJson as unknown as ProCyclistPostureDataset,
  paulSeixasJson as unknown as ProCyclistPostureDataset,
  tomPidcockJson as unknown as ProCyclistPostureDataset,
  jasperPhilipsenJson as unknown as ProCyclistPostureDataset,
  jonasVingegaardJson as unknown as ProCyclistPostureDataset,
];

export const PRO_POSTURE_BY_ID: Readonly<Record<ProCyclistId, ProCyclistPostureDataset>> = {
  'tadej-pogacar': PRO_POSTURE_PROFILES[0],
  'remco-evenepoel': PRO_POSTURE_PROFILES[1],
  'isaac-del-toro': PRO_POSTURE_PROFILES[2],
  'paul-seixas': PRO_POSTURE_PROFILES[3],
  'tom-pidcock': PRO_POSTURE_PROFILES[4],
  'jasper-philipsen': PRO_POSTURE_PROFILES[5],
  'jonas-vingegaard': PRO_POSTURE_PROFILES[6],
};

export function getProPostureProfile(id: ProCyclistId): ProCyclistPostureDataset {
  return PRO_POSTURE_BY_ID[id];
}
