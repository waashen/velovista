import * as THREE from 'three';

const _ikDelta = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikPerp = new THREE.Vector3();
const _ikFallback = new THREE.Vector3(0, -1, 0);

/**
 * Solves 2-bone inverse kinematics in the sagittal (Y, Z) plane using
 * the law of cosines so the knee always bends forward toward the bars.
 */
export function solveLegIK(
  hipY: number,
  hipZ: number,
  ankleY: number,
  ankleZ: number,
  thighLen: number = 0.43,
  shinLen: number = 0.42,
): { kneeY: number; kneeZ: number } {
  const dy = ankleY - hipY;
  const dz = ankleZ - hipZ;
  const maxReach = thighLen + shinLen - 0.005;
  const d = Math.max(0.18, Math.min(maxReach, Math.hypot(dy, dz)));

  const a = (thighLen * thighLen - shinLen * shinLen + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, thighLen * thighLen - a * a));
  const uy = dy / d;
  const uz = dz / d;

  // Since hip is above ankle (uy < 0), (uz, -uy) points forward (+Z).
  return {
    kneeY: hipY + a * uy + h * uz,
    kneeZ: hipZ + a * uz - h * uy,
  };
}

/**
 * Solves 3D 2-bone arm inverse kinematics using the law of cosines and a pole
 * direction vector so elbows track naturally down/back/outward while hands
 * stay locked to swaying handlebar hoods during standing sprints.
 */
export function solveArmIK(
  shoulder: THREE.Vector3,
  hand: THREE.Vector3,
  upperLen: number,
  forearmLen: number,
  poleDir: THREE.Vector3,
  outElbow: THREE.Vector3,
): THREE.Vector3 {
  _ikDelta.subVectors(hand, shoulder);
  const rawDist = _ikDelta.length();
  const minReach = Math.abs(upperLen - forearmLen) + 0.01;
  const maxReach = upperLen + forearmLen - 0.004;
  const d = Math.max(minReach, Math.min(maxReach, rawDist));

  if (rawDist > 1e-5) {
    _ikDir.copy(_ikDelta).multiplyScalar(1 / rawDist);
  } else {
    _ikDir.set(0, -1, 0);
  }

  const a = (upperLen * upperLen - forearmLen * forearmLen + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, upperLen * upperLen - a * a));

  _ikPerp.copy(poleDir).addScaledVector(_ikDir, -poleDir.dot(_ikDir));
  if (_ikPerp.lengthSq() < 1e-6) {
    _ikPerp.copy(_ikFallback).addScaledVector(_ikDir, -_ikFallback.dot(_ikDir));
  }
  _ikPerp.normalize();

  return outElbow
    .copy(shoulder)
    .addScaledVector(_ikDir, a)
    .addScaledVector(_ikPerp, h);
}
