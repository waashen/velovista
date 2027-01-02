export { disposeObject3D } from './core/disposeObject3D';
export {
  GRAPHICS_QUALITY_PRESETS,
  LOD_DISTANCE_PRESETS,
  RIDER_SHADOW_LAYER,
  SHADOW_SOFTNESS_PRESETS,
  WORLD_SHADOW_LAYER,
  applyDualCrispRiderShadowShader,
  createConfiguredRenderer,
  createOutdoorEnvironment,
  createStudioEnvironment,
  teardownRenderer,
  type ConfiguredRendererOptions,
  type GraphicsQualityPreset,
  type LodDistancePreset,
  type ShadowSoftnessPreset,
} from './core/webGlUtils';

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
  DEFAULT_FEMALE_BODY_MEASUREMENTS,
  getDefaultBodyMeasurements,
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
  ROAD_PATTERN_TILES,
  REGIONAL_FLORA_SPECIES,
  EZ_TREE_SPECIES,
  TERRAIN_LAT_OFFSETS,
  TERRAIN_COLS_PER_SIDE,
  COASTAL_WATER_Y,
  createRoadTexture,
  createRoadBumpTexture,
  createSkyDome,
  buildSceneryProp,
  buildBackgroundTreeProp,
  computeCameraViewDepthM,
  createGroundContactShadow,
  wrapPropWithLod,
  getThemeFloraDensityConfig,
  evaluateRoadsideFloraVisibility,
  createEzTreeTemplateCache,
  loadEzTreeTemplateCache,
  disposeEzTreeTemplateCache,
  createGrassClumpGeometry,
  getRegionalGrassPalette,
  getRegionalGrassTexture,
  createVergeAccentGeometry,
  getRegionalAccentPalette,
  getRegionalAccentTexture,
  fbm2D,
  sampleTerrainOffsetY,
  sampleTerrainLandcover,
  sampleTerrainColor,
  createTerrainDetailTexture,
  getTerrainDetailTexture,
  getRockPbrTextures,
  applyTerrainAntiTilingShader,
  buildMountainHorizon,
  buildCoastalOceanMesh,
  buildCorridorWaterSurfaceMesh,
  LAKE_WATER_LAT_OFFSETS,
  buildCurvedLakeWaterRibbon,
  buildRoadsideDelineator,
  buildRoadSurfaceDecal,
  buildArchGantry,
  buildVolumetricSunRig,
  type CurvedLakeWaterRibbon,
  type EzTreeTemplateCache,
  type FloraLodOptions,
  type RockPbrTextures,
  type TerrainDetailTextures,
  type ThemeFloraDensityConfig,
  type VolumetricSunRig,
} from './world/worldMeshes';
export {
  computeCameraWindowStartM,
  createCameraRigState,
  updateStageCamera,
  type CameraRigState,
  type UpdateStageCameraParams,
} from './world/cameraController';
export {
  DEFAULT_MAX_ANCHOR_DRIFT_M,
  resolveRingBufferSlotUpdate,
  type RingBufferSlotPlan,
  type RingBufferSlotPlanInput,
} from './world/ringBufferSlots';
