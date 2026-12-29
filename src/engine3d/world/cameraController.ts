import * as THREE from 'three';
import type { CameraViewMode } from '../../types/ride';

export interface CameraRigState {
  camPos: THREE.Vector3;
  camLook: THREE.Vector3;
  targetCamPos: THREE.Vector3;
  targetCamLook: THREE.Vector3;
  rollRad: number;
}

export interface UpdateStageCameraParams {
  cameraMode: CameraViewMode;
  dt: number;
  playerLaneX: number;
  backWorldX: number;
  backWorldY: number;
  aheadWorldX: number;
  aheadWorldY: number;
  bankRollRad?: number;
}

export function createCameraRigState(
  initialPos: THREE.Vector3 = new THREE.Vector3(1.25, 2.25, -4.55),
  initialLook: THREE.Vector3 = new THREE.Vector3(0.81, 1.15, 10),
): CameraRigState {
  return {
    camPos: initialPos.clone(),
    camLook: initialLook.clone(),
    targetCamPos: initialPos.clone(),
    targetCamLook: initialLook.clone(),
    rollRad: 0,
  };
}

/**
 * Updates a spring-damped multi-angle stage camera matching MyWhoosh / Zwift viewpoints:
 * 'chase', 'pov', 'side', and 'drone'.
 */
export function updateStageCamera(
  camera: THREE.PerspectiveCamera,
  state: CameraRigState,
  params: UpdateStageCameraParams,
): void {
  const {
    cameraMode,
    dt,
    playerLaneX,
    backWorldX,
    backWorldY,
    aheadWorldX,
    aheadWorldY,
  } = params;

  const { camPos, camLook, targetCamPos, targetCamLook } = state;

  if (cameraMode === 'chase') {
    targetCamPos.set(backWorldX + playerLaneX, backWorldY + 2.25, -4.55);
    targetCamLook.set(aheadWorldX + playerLaneX * 0.65, aheadWorldY + 1.15, 10);
  } else if (cameraMode === 'pov') {
    targetCamPos.set(playerLaneX, 1.48, 0.28);
    targetCamLook.set(aheadWorldX + playerLaneX * 0.5, aheadWorldY + 1.25, 14);
  } else if (cameraMode === 'side') {
    targetCamPos.set(playerLaneX + 4.35, 1.75, 1.2);
    targetCamLook.set(playerLaneX, 0.95, 0.2);
  } else {
    // drone
    targetCamPos.set(backWorldX + playerLaneX - 6.8, backWorldY + 7.2, -9.5);
    targetCamLook.set(aheadWorldX * 0.5 + playerLaneX * 0.5, 1.0, 4.5);
  }

  const damp = cameraMode === 'pov' ? 1 : Math.min(1, dt * 6.5);
  camPos.lerp(targetCamPos, damp);
  camLook.lerp(targetCamLook, damp);
  const targetRoll =
    cameraMode === 'chase'
      ? (params.bankRollRad ?? 0) * 0.22
      : cameraMode === 'pov'
        ? (params.bankRollRad ?? 0) * 0.35
        : 0;
  state.rollRad += (targetRoll - state.rollRad) * Math.min(1, dt * 6);
  camera.up.set(-Math.sin(state.rollRad), Math.cos(state.rollRad), 0);
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}

/**
 * Computes the Z start offset (relative to the rider at Z = 0) for a sliding
 * road/terrain/flora window centered around what the active camera can see.
 * Fixes rear world cutoff in the `side` camera where `camDirZ` is near zero or negative.
 */
export function computeCameraWindowStartM(
  camZ: number,
  camDirZ: number,
  spanM: number,
): number {
  const fwdFrac = Math.max(0.08, Math.min(0.92, 0.5 + camDirZ * 0.42));
  return camZ - spanM * (1 - fwdFrac);
}
