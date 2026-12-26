export { disposeObject3D } from './core/disposeObject3D';
export {
  createConfiguredRenderer,
  teardownRenderer,
  type ConfiguredRendererOptions,
} from './core/webGlUtils';

export { solveLegIK } from './kinematics/ikSolver';

export { createHoloReplayMaterial } from './shaders/holoReplayMaterial';

export { WHEEL_OUTER_RADIUS_M, getWheelTireTexture } from './textures/tireTextures';

export { createCyclistRig3D } from './cyclist/createCyclistRig3D';
export { loadCustomGlbRig } from './cyclist/glbRigLoader';
export {
  alignSegmentBetween,
  buildAeroTubeSegment,
  buildTubeSegment,
  buildSculptedLimbGeometry,
} from './cyclist/meshPrimitives';
export { buildAeroWheel } from './cyclist/wheels';
export {
  FRAME_BUILDERS,
  buildFrameCockpit,
  type FrameAnchors,
  type FrameBuilder,
  type FrameBuilderContext,
} from './cyclist/frames';
export {
  buildRiderAnatomy,
  type ArmJointRefs,
  type LegJointRefs,
  type RiderAnatomyRefs,
} from './cyclist/riderAnatomy';
export {
  UCI_RAINBOW_COLORS,
  type CyclistRigUpdateState,
  type CyclistRig3D,
  type CreateCyclistRigOptions,
  type CyclistMaterials,
} from './cyclist/types';

export { THEME_VISUALS, roadCurveX, type ThemeVisuals } from './world/themes';
export {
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
