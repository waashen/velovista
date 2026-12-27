/**
 * Pure TypeScript 2D/3D vector and inverse-kinematics primitives.
 * Zero Three.js dependencies so Sports Dynamics stays renderer-agnostic.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function vec3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Rotates a local vector by Euler angles matching Three.js intrinsic 'XYZ' order
 * (`R = R_x * R_y * R_z`, so vector is rotated around Z, then Y, then X).
 */
export function rotateEulerXYZ(v: Vec3, rx: number, ry: number, rz: number): Vec3 {
  // 1. Rotate around Z
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  const x1 = v.x * cz - v.y * sz;
  const y1 = v.x * sz + v.y * cz;
  const z1 = v.z;

  // 2. Rotate around Y
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const x2 = x1 * cy + z1 * sy;
  const y2 = y1;
  const z2 = -x1 * sy + z1 * cy;

  // 3. Rotate around X
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  return {
    x: x2,
    y: y2 * cx - z2 * sx,
    z: y2 * sx + z2 * cx,
  };
}

/**
 * Exact 2-bone law-of-cosines leg IK solver in the sagittal (Y/Z) plane.
 * Forward (+Z) bends the knee naturally forward for cycling.
 */
export function solveLegIK2D(
  hipY: number,
  hipZ: number,
  ankleY: number,
  ankleZ: number,
  thighLen: number,
  shinLen: number,
): { kneeY: number; kneeZ: number } {
  const dy = ankleY - hipY;
  const dz = ankleZ - hipZ;
  const maxReach = thighLen + shinLen - 0.005;
  const minReach = Math.abs(thighLen - shinLen) + 0.02;
  const rawDist = Math.hypot(dy, dz);
  const d = Math.max(minReach, Math.min(maxReach, rawDist));

  const cosA = (thighLen * thighLen + d * d - shinLen * shinLen) / (2 * thighLen * d);
  const clampedCos = Math.max(-1, Math.min(1, cosA));
  const sinA = Math.sqrt(Math.max(0, 1 - clampedCos * clampedCos));

  const invD = rawDist > 1e-5 ? 1 / rawDist : 1;
  const dirY = dy * invD;
  const dirZ = dz * invD;

  // Forward perpendicular in (Y, Z) plane has positive Z when pointing downward
  let perpY = dirZ;
  let perpZ = -dirY;
  if (perpZ < 0) {
    perpY = -perpY;
    perpZ = -perpZ;
  }

  return {
    kneeY: hipY + (dirY * clampedCos + perpY * sinA) * thighLen,
    kneeZ: hipZ + (dirZ * clampedCos + perpZ * sinA) * thighLen,
  };
}

/**
 * Exact 3D 2-bone law-of-cosines leg IK solver using a knee pole hint vector.
 * Guarantees exact 3D thigh and shin bone lengths even under lateral sprint bike whip.
 */
export function solveLegIK3D(
  hip: Vec3,
  ankle: Vec3,
  thighLen: number,
  shinLen: number,
  kneePoleDir: Vec3,
): Vec3 {
  const dx = ankle.x - hip.x;
  const dy = ankle.y - hip.y;
  const dz = ankle.z - hip.z;
  const rawDist = Math.hypot(dx, dy, dz);
  const maxReach = thighLen + shinLen - 0.005;
  const minReach = Math.abs(thighLen - shinLen) + 0.02;
  const d = Math.max(minReach, Math.min(maxReach, rawDist));

  const invD = rawDist > 1e-5 ? 1 / rawDist : 1;
  const ux = dx * invD;
  const uy = dy * invD;
  const uz = dz * invD;

  const pDotU = kneePoleDir.x * ux + kneePoleDir.y * uy + kneePoleDir.z * uz;
  let px = kneePoleDir.x - ux * pDotU;
  let py = kneePoleDir.y - uy * pDotU;
  let pz = kneePoleDir.z - uz * pDotU;
  let pLen = Math.hypot(px, py, pz);
  if (pLen <= 1e-5) {
    // Fallback forward pole (+Z) orthogonalized against hip->ankle
    px = -ux * uz;
    py = -uy * uz;
    pz = 1 - uz * uz;
    pLen = Math.hypot(px, py, pz) || 1;
  }
  px /= pLen;
  py /= pLen;
  pz /= pLen;

  const cosA = (thighLen * thighLen + d * d - shinLen * shinLen) / (2 * thighLen * d);
  const clampedCos = Math.max(-1, Math.min(1, cosA));
  const sinA = Math.sqrt(Math.max(0, 1 - clampedCos * clampedCos));

  const along = clampedCos * thighLen;
  const bend = sinA * thighLen;
  return {
    x: hip.x + ux * along + px * bend,
    y: hip.y + uy * along + py * bend,
    z: hip.z + uz * along + pz * bend,
  };
}

/**
 * Allocation-free 3D 2-bone arm IK solver using a pole hint vector.
 */
export function solveArmIK3D(
  shoulder: Vec3,
  wrist: Vec3,
  upperLen: number,
  forearmLen: number,
  poleDir: Vec3,
): Vec3 {
  const dx = wrist.x - shoulder.x;
  const dy = wrist.y - shoulder.y;
  const dz = wrist.z - shoulder.z;
  const rawDist = Math.hypot(dx, dy, dz);
  const maxReach = upperLen + forearmLen - 0.005;
  const minReach = Math.abs(upperLen - forearmLen) + 0.02;
  const d = Math.max(minReach, Math.min(maxReach, rawDist));

  const invD = rawDist > 1e-5 ? 1 / rawDist : 1;
  const ux = dx * invD;
  const uy = dy * invD;
  const uz = dz * invD;

  const pDotU = poleDir.x * ux + poleDir.y * uy + poleDir.z * uz;
  let px = poleDir.x - ux * pDotU;
  let py = poleDir.y - uy * pDotU;
  let pz = poleDir.z - uz * pDotU;
  const pLen = Math.hypot(px, py, pz);
  if (pLen > 1e-5) {
    px /= pLen;
    py /= pLen;
    pz /= pLen;
  } else {
    px = 0;
    py = -1;
    pz = 0;
  }

  const cosA = (upperLen * upperLen + d * d - forearmLen * forearmLen) / (2 * upperLen * d);
  const clampedCos = Math.max(-1, Math.min(1, cosA));
  const sinA = Math.sqrt(Math.max(0, 1 - clampedCos * clampedCos));

  const along = clampedCos * upperLen;
  const bend = sinA * upperLen;
  return {
    x: shoulder.x + ux * along + px * bend,
    y: shoulder.y + uy * along + py * bend,
    z: shoulder.z + uz * along + pz * bend,
  };
}

/**
 * Returns the interior 3D angle (in degrees, [0, 180]) formed at `vertex` by rays `a - vertex` and `b - vertex`.
 */
export function angleBetweenDeg(a: Vec3, vertex: Vec3, b: Vec3): number {
  const ax = a.x - vertex.x;
  const ay = a.y - vertex.y;
  const az = a.z - vertex.z;
  const bx = b.x - vertex.x;
  const by = b.y - vertex.y;
  const bz = b.z - vertex.z;
  const la = Math.hypot(ax, ay, az);
  const lb = Math.hypot(bx, by, bz);
  if (la < 1e-6 || lb < 1e-6) return 0;
  const cos = Math.max(-1, Math.min(1, (ax * bx + ay * by + az * bz) / (la * lb)));
  return (Math.acos(cos) * 180) / Math.PI;
}
