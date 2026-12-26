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
