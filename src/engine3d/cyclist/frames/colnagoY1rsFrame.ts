import * as THREE from 'three';
import { buildAeroTubeSegment, buildTubeSegment } from '../meshPrimitives';
import { UCI_RAINBOW_COLORS } from '../types';
import type { FrameBuilderContext } from './index';

/**
 * Builds the Colnago Y1Rs aero road frame modeled after true CAD proportions:
 * - Wheel-hugging curved lower seat tube -> forward-angled DEFY strut ->
 *   cantilevered upper Y-arm leaving the signature open aerodynamic rear cutout
 * - Deep curved front-wheel-hugging Kamm-tail down tube + flush Elite aero bottle
 * - External bayonet fork crown clearing the 0.339m front tire + raw carbon tips
 * - Authentic YSWC 5-band UCI World Champion stripes on top tube & both fork blades
 * - Proprietary CC.Y1 gullwing "WYND" V-stem integrated cockpit with open V center
 */
export function buildColnagoY1rsFrame(ctx: FrameBuilderContext): void {
  const { target, bike, materials, anchors } = ctx;
  const { frameMat, rearCarbonMat, darkPartMat, castShadow, isHolo } = materials;
  const { vBB, vSeatTop, vHeadTop, vHeadBot, vRearAxleL, vRearAxleR, vFrontAxleL, vFrontAxleR } =
    anchors;
  const dStack = anchors.deltaStackM ?? 0;
  const dReach = anchors.deltaReachM ?? 0;
  const dStem = anchors.deltaStemM ?? 0;
  const dFC = anchors.deltaFrontCenterM ?? 0;
  const barHW = anchors.barHalfWidthM ?? 0.193;
  const barReach = anchors.barReachM ?? 0.079;
  const barDrop = anchors.barDropM ?? 0.13;
  const bbShiftY = vBB.y - 0.268;
  const zBarShift = dReach + dStem;
  const yBarShift = dStack + bbShiftY;

  // Rear wheel centered at (0, 0.34, -0.482), outer radius 0.339m -> front edge at z = -0.143
  // Seat tube (~73.8°) runs almost parallel with the virtual seatpost line
  const vStMid1 = new THREE.Vector3(0, 0.415 + bbShiftY * 0.5, -0.123);
  const vStMid2 = new THREE.Vector3(0, 0.51 + dStack * 0.35 + bbShiftY * 0.5, -0.15);
  const vDefyNode = new THREE.Vector3(0, 0.6 + dStack * 0.55 + bbShiftY * 0.5, -0.178);
  const vDefyStayJoinL = new THREE.Vector3(-0.014, vDefyNode.y, -0.181);
  const vDefyStayJoinR = new THREE.Vector3(0.014, vDefyNode.y, -0.181);

  // High compact DEFY Dual-Y signature cluster aligned parallel to seatpost (180 cm Size M)
  const vTopJoin = new THREE.Vector3(0, 0.748 + dStack * 0.8 + bbShiftY * 0.6, -0.202 - dReach * 0.18);
  const vSeatCollar = new THREE.Vector3(0, 0.774 + dStack * 0.8 + bbShiftY * 0.6, -0.226 - dReach * 0.22);

  // Front bayonet nose fairing & external fork shoulders clearing 0.339m front tire
  const vBayonetBot = new THREE.Vector3(0, 0.688 + bbShiftY + dStack * 0.6, 0.37 + dFC);
  const vBayonetTop = new THREE.Vector3(0, 0.828 + yBarShift, 0.332 + dReach);
  const vForkShoulderL = new THREE.Vector3(-0.043, 0.668 + bbShiftY + dStack * 0.45, 0.364 + dFC);
  const vForkShoulderR = new THREE.Vector3(0.043, 0.668 + bbShiftY + dStack * 0.45, 0.364 + dFC);
  const vForkMidL = new THREE.Vector3(-0.048, 0.504 + bbShiftY * 0.5 + dStack * 0.22, 0.432 + dFC * 0.92);
  const vForkMidR = new THREE.Vector3(0.048, 0.504 + bbShiftY * 0.5 + dStack * 0.22, 0.432 + dFC * 0.92);

  const vChainStartL = new THREE.Vector3(-0.022, vBB.y, vBB.z);
  const vChainStartR = new THREE.Vector3(0.022, vBB.y, vBB.z);

  target.add(
    // Wheel-hugging lower seat tube (raw carbon base -> pearl white into DEFY node)
    buildAeroTubeSegment(vBB, vStMid1, 0.015, 0.052, 0.048, rearCarbonMat, castShadow),
    buildAeroTubeSegment(vStMid1, vStMid2, 0.015, 0.048, 0.046, rearCarbonMat, castShadow),
    buildAeroTubeSegment(vStMid2, vDefyNode, 0.015, 0.046, 0.044, frameMat, castShadow),
    // DEFY forward-angled lower Y-strut
    buildAeroTubeSegment(vDefyNode, vTopJoin, 0.015, 0.046, 0.042, frameMat, castShadow),
    // DEFY cantilevered upper rear Y-arm (leaves unmistakable open triangle above rear wheel!)
    buildAeroTubeSegment(vTopJoin, vSeatCollar, 0.015, 0.044, 0.038, frameMat, castShadow),
    // Proprietary bladed aero seatpost (internal hidden clamp)
    buildAeroTubeSegment(vSeatCollar, vSeatTop, 0.011, 0.038, 0.034, darkPartMat, castShadow),
    // Sloping aero top tube
    buildAeroTubeSegment(vTopJoin, vHeadTop, 0.016, 0.04, 0.044, frameMat, castShadow),
    // Ultra-narrow head tube + integrated forward bayonet nose fairing
    buildAeroTubeSegment(vHeadBot, vHeadTop, 0.015, 0.052, 0.05, frameMat, castShadow),
    buildAeroTubeSegment(vBayonetBot, vBayonetTop, 0.012, 0.036, 0.032, frameMat, castShadow),
    // Dropped raw-carbon chainstays & seatstays feeding into the DEFY lower Y node
    buildAeroTubeSegment(vChainStartL, vRearAxleL, 0.009, 0.034, 0.02, rearCarbonMat, castShadow),
    buildAeroTubeSegment(vChainStartR, vRearAxleR, 0.009, 0.034, 0.02, rearCarbonMat, castShadow),
    buildAeroTubeSegment(vRearAxleL, vDefyStayJoinL, 0.007, 0.02, 0.022, rearCarbonMat, castShadow),
    buildAeroTubeSegment(vRearAxleR, vDefyStayJoinR, 0.007, 0.02, 0.022, rearCarbonMat, castShadow),
    // External bayonet fork crown clearing the front tire + bladed white/carbon fork legs
    buildAeroTubeSegment(vHeadBot, vForkShoulderL, 0.014, 0.046, 0.044, frameMat, castShadow),
    buildAeroTubeSegment(vHeadBot, vForkShoulderR, 0.014, 0.046, 0.044, frameMat, castShadow),
    buildAeroTubeSegment(vForkShoulderL, vForkMidL, 0.011, 0.046, 0.042, frameMat, castShadow),
    buildAeroTubeSegment(vForkShoulderR, vForkMidR, 0.011, 0.046, 0.042, frameMat, castShadow),
    buildAeroTubeSegment(vForkMidL, vFrontAxleL, 0.01, 0.042, 0.026, rearCarbonMat, castShadow),
    buildAeroTubeSegment(vForkMidR, vFrontAxleR, 0.01, 0.042, 0.026, rearCarbonMat, castShadow),
  );

  // Curved front-wheel-hugging Kamm-tail down tube clearing 0.339m front tire
  const vDt0 = vHeadBot;
  const vDt1 = new THREE.Vector3(0, 0.58 + bbShiftY + dStack * 0.42, 0.218 + dReach * 0.65);
  const vDt2 = new THREE.Vector3(0, 0.462 + bbShiftY + dStack * 0.2, 0.132 + dReach * 0.35);
  const vDt3 = new THREE.Vector3(0, 0.352 + bbShiftY, 0.025 + dReach * 0.12);
  target.add(
    buildAeroTubeSegment(vDt0, vDt1, 0.019, 0.06, 0.058, frameMat, castShadow),
    buildAeroTubeSegment(vDt1, vDt2, 0.019, 0.058, 0.056, frameMat, castShadow),
    buildAeroTubeSegment(vDt2, vDt3, 0.019, 0.056, 0.054, frameMat, castShadow),
    buildAeroTubeSegment(vDt3, vBB, 0.02, 0.054, 0.052, frameMat, castShadow),
  );

  // Integrated Colnago x Elite flush aero bottle cage shroud + dark aero bidon
  const shroudA = new THREE.Vector3(0, 0.348, 0.028);
  const shroudB = new THREE.Vector3(0, 0.516, 0.172);
  const sDir = new THREE.Vector3().subVectors(shroudB, shroudA).normalize();
  const sPerp = new THREE.Vector3(0, sDir.z, -sDir.y).normalize();
  if (sPerp.y < 0) sPerp.negate();
  target.add(
    buildAeroTubeSegment(
      shroudA.clone().addScaledVector(sPerp, 0.024),
      shroudB.clone().addScaledVector(sPerp, 0.024),
      0.018,
      0.036,
      0.034,
      rearCarbonMat,
      false,
    ),
    buildAeroTubeSegment(
      shroudA.clone().addScaledVector(sPerp, 0.044),
      shroudB.clone().addScaledVector(sPerp, 0.044),
      0.024,
      0.052,
      0.048,
      darkPartMat,
      castShadow,
    ),
  );

  // Authentic YSWC 5-band UCI World Champion rainbow stripes (top tube + both fork blades)
  if (bike?.rainbowStripes && !isHolo) {
    const ttStart = new THREE.Vector3().lerpVectors(vTopJoin, vHeadTop, 0.52);
    const ttEnd = new THREE.Vector3().lerpVectors(vTopJoin, vHeadTop, 0.7);
    const fLStart = new THREE.Vector3().lerpVectors(vForkShoulderL, vForkMidL, 0.55);
    const fLEnd = new THREE.Vector3().lerpVectors(vForkShoulderL, vForkMidL, 0.95);
    const fRStart = new THREE.Vector3().lerpVectors(vForkShoulderR, vForkMidR, 0.55);
    const fREnd = new THREE.Vector3().lerpVectors(vForkShoulderR, vForkMidR, 0.95);

    UCI_RAINBOW_COLORS.forEach((hex, idx) => {
      const bandMat = new THREE.MeshStandardMaterial({
        color: hex,
        roughness: 0.22,
        metalness: 0.16,
      });
      const t0 = idx / 5;
      const t1 = (idx + 1) / 5;
      target.add(
        buildAeroTubeSegment(
          new THREE.Vector3().lerpVectors(ttStart, ttEnd, t0),
          new THREE.Vector3().lerpVectors(ttStart, ttEnd, t1),
          0.0168,
          0.0445,
          0.0445,
          bandMat,
          false,
        ),
        buildAeroTubeSegment(
          new THREE.Vector3().lerpVectors(fLStart, fLEnd, t0),
          new THREE.Vector3().lerpVectors(fLStart, fLEnd, t1),
          0.0118,
          0.0445,
          0.0445,
          bandMat,
          false,
        ),
        buildAeroTubeSegment(
          new THREE.Vector3().lerpVectors(fRStart, fREnd, t0),
          new THREE.Vector3().lerpVectors(fRStart, fREnd, t1),
          0.0118,
          0.0445,
          0.0445,
          bandMat,
          false,
        ),
      );
    });
  }

  // Proprietary CC.Y1 gullwing "WYND" V-stem integrated cockpit scaled to frame size (180 cm Size M)
  const vMountBase = new THREE.Vector3(0, 0.85 + yBarShift, 0.344 + zBarShift);
  const vComputerPos = new THREE.Vector3(0, 0.876 + yBarShift, 0.464 + zBarShift);
  target.add(
    buildTubeSegment(vMountBase, vComputerPos, 0.007, 0.006, darkPartMat, 6, false),
  );
  const gpsUnit = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.012, 0.078), darkPartMat);
  gpsUnit.position.set(0, 0.88 + yBarShift, 0.47 + zBarShift);
  gpsUnit.rotation.x = -0.18;
  target.add(gpsUnit);

  const dropFlareX = barHW + 0.011;
  for (const s of [-1, 1]) {
    // Open V-stem riser arm rising forward, upward, and outward from bayonet steerer top
    const vStemBase = new THREE.Vector3(s * 0.012, 0.826 + yBarShift, 0.318 + dReach);
    const vPeak = new THREE.Vector3(s * (barHW * 0.467), 0.876 + yBarShift, 0.406 + zBarShift);
    const vTopOuter = new THREE.Vector3(s * barHW, 0.872 + yBarShift, 0.421 + zBarShift);

    target.add(
      buildAeroTubeSegment(vStemBase, vPeak, 0.012, 0.034, 0.03, darkPartMat, castShadow),
      buildAeroTubeSegment(vPeak, vTopOuter, 0.013, 0.028, 0.025, darkPartMat, castShadow),
    );

    // Narrow flared race drops matching active frame bar width/reach/drop
    const zHood = 0.421 + zBarShift + barReach;
    const yDrop = 0.872 + yBarShift - barDrop;
    const dropCurve = new THREE.CatmullRomCurve3([
      vTopOuter,
      new THREE.Vector3(s * barHW, 0.866 + yBarShift, zHood),
      new THREE.Vector3(s * dropFlareX, yDrop, zHood),
      new THREE.Vector3(s * dropFlareX, yDrop - 0.008, zHood - 0.085),
    ]);
    const dropMesh = new THREE.Mesh(
      new THREE.TubeGeometry(dropCurve, 18, 0.0145, 8, false),
      darkPartMat,
    );
    dropMesh.castShadow = castShadow;
    target.add(dropMesh);

    // Upturned STI shifter hood + slim carbon brake lever
    const hood = new THREE.Mesh(new THREE.CapsuleGeometry(0.0165, 0.052, 6, 8), darkPartMat);
    hood.position.set(s * barHW, 0.892 + yBarShift, zHood - 0.009);
    hood.rotation.x = 0.26;
    target.add(hood);

    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.092, 0.014), darkPartMat);
    lever.position.set(s * (barHW + 0.004), 0.814 + yBarShift, zHood + 0.017);
    lever.rotation.x = 0.14;
    target.add(lever);
  }
}
