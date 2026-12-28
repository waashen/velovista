export { disposeObject3D } from './core/disposeObject3D';
export {
  createConfiguredRenderer,
  createStudioEnvironment,
  teardownRenderer,
  type ConfiguredRendererOptions,
} from './core/webGlUtils';

export { solveLegIK, solveArmIK } from './kinematics/ikSolver';
export {
  solveRiderPose,
  createRiderPoseBlendState,
  type RiderPose,
  type RiderJointAngles,
  type RiderPoseBlendState,
  type RiderPoseInput,
} from '../core/dynamics/riderPose';
export {
  resolveBikeFit,
  BIKE_FRAME_SIZES,
  BIKE_FRAME_SIZE_CHART,
  DEFAULT_BODY_MEASUREMENTS,
  type FrameSizeGeometrySpec,
  type ProportionProfile,
  type ResolvedBikeFit,
} from '../core/dynamics/bikeFitSizing';

export { createHoloReplayMaterial } from './shaders/holoReplayMaterial';

export { WHEEL_OUTER_RADIUS_M, getWheelTireTexture } from './textures/tireTextures';
export { getLensEnvMap } from './textures/lensEnvTexture';
export {
  ensureMetricBoxUvs,
  getPbrMicroMaps,
  type PbrMicroMapSet,
  type PbrMicroMaterialKind,
} from './textures/pbrMicroTextures';

export { createCyclistRig3D } from './cyclist/createCyclistRig3D';
export { loadCustomGlbRig, type LoadCustomGlbOptions } from './cyclist/glbRigLoader';
export {
  loadGlbCharacter,
  exportCyclistRigToGlb,
  type LoadedGlbCharacter,
  type LoadGlbCharacterOptions,
  type ExportCyclistGlbOptions,
} from './cyclist/glbCharacterLoader';
export {
  mapHumanoidBones,
  createGlbHumanoidDriver,
  ALL_HUMANOID_SLOTS,
  type HumanoidBoneSlot,
  type GlbRigConvention,
  type GlbMappingReport,
  type BoneMapResult,
  type GlbHumanoidDriver,
  type GlbHumanoidDriverOptions,
} from './cyclist/humanoidBoneDriver';
export {
  alignSegmentBetween,
  alignLimbBetween,
  buildAeroTubeSegment,
  buildTubeSegment,
  buildCyclistThighGeometry,
  buildCyclistCalfGeometry,
  buildCyclistUpperArmGeometry,
  buildCyclistClavicleGeometry,
  buildCyclistNeckGeometry,
  buildCyclistForearmGeometry,
  buildAnatomicalFootGeometry,
  buildRoadShoeShellGeometry,
  buildAnatomicalLimbGeometry,
  buildSculptedLimbGeometry,
  buildCurvedTorsoGeometry,
  type CurvedTorsoOptions,
} from './cyclist/meshPrimitives';
export { buildAeroWheel } from './cyclist/wheels';
export {
  FRAME_BUILDERS,
  buildFrameCockpit,
  type FrameAnchors,
  type FrameBuilder,
  type FrameBuilderContext,
} from './cyclist/frames';
export { buildProHeadAndHelmet, buildSeparatedHeadGear } from './cyclist/headAndHelmet';
export { buildCyclistBody } from './cyclist/cyclistBody';
export { buildCyclistApparel } from './cyclist/cyclistApparel';
export {
  buildRiderAnatomy,
  type ArmJointRefs,
  type LegJointRefs,
  type RiderAnatomyRefs,
} from './cyclist/riderAnatomy';
export {
  UCI_RAINBOW_COLORS,
  type CyclistApparelGroups,
  type RiderPosturePreset,
  type CyclistRigUpdateState,
  type CyclistRig3D,
  type CreateCyclistRigOptions,
  type CyclistMaterials,
} from './cyclist/types';

export { THEME_VISUALS, roadCurveX, type ThemeVisuals } from './world/themes';
export {
  ROAD_TILE_LENGTH_M,
  createRoadTexture,
  createSkyDome,
  buildSceneryProp,
  buildArchGantry,
} from './world/worldMeshes';
export {
  createCameraRigState,
  updateStageCamera,
  type CameraRigState,
  type UpdateStageCameraParams,
} from './world/cameraController';
