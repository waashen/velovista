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

  // Rear wheel centered at (0, 0.34, -0.482), outer radius 0.339m -> front edge at z = -0.143
  // Seat tube (~73.8°) runs almost parallel with the 74.0° virtual seatpost line
  const vStMid1 = new THREE.Vector3(0, 0.41, -0.121);
  const vStMid2 = new THREE.Vector3(0, 0.5, -0.147);
  const vDefyNode = new THREE.Vector3(0, 0.585, -0.172);
  const vDefyStayJoinL = new THREE.Vector3(-0.014, 0.585, -0.175);
  const vDefyStayJoinR = new THREE.Vector3(0.014, 0.585, -0.175);

  // High compact DEFY Dual-Y signature cluster aligned parallel to the 74.0° seatpost
  const vTopJoin = new THREE.Vector3(0, 0.728, -0.196);
  const vSeatCollar = new THREE.Vector3(0, 0.754, -0.22);

  // Front bayonet nose fairing & external fork shoulders clearing 0.339m front tire (rear edge z = +0.157)
  const vBayonetBot = new THREE.Vector3(0, 0.684, 0.366);
  const vBayonetTop = new THREE.Vector3(0, 0.816, 0.326);
  const vForkShoulderL = new THREE.Vector3(-0.043, 0.668, 0.364);
  const vForkShoulderR = new THREE.Vector3(0.043, 0.668, 0.364);
  const vForkMidL = new THREE.Vector3(-0.048, 0.504, 0.432);
  const vForkMidR = new THREE.Vector3(0.048, 0.504, 0.432);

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

  // Curved front-wheel-hugging Kamm-tail down tube clearing 0.339m front tire (z = +0.157)
  const vDt0 = vHeadBot;
  const vDt1 = new THREE.Vector3(0, 0.58, 0.218);
  const vDt2 = new THREE.Vector3(0, 0.462, 0.132);
  const vDt3 = new THREE.Vector3(0, 0.352, 0.025);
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

  // Proprietary CC.Y1 gullwing "WYND" V-stem integrated cockpit (115mm stem, 377mm hoods, 400mm drops, 79mm reach, 130mm drop)
  const vMountBase = new THREE.Vector3(0, 0.822, 0.34);
  const vComputerPos = new THREE.Vector3(0, 0.848, 0.456);
  target.add(
    buildTubeSegment(vMountBase, vComputerPos, 0.007, 0.006, darkPartMat, 6, false),
  );
  const gpsUnit = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.012, 0.078), darkPartMat);
  gpsUnit.position.set(0, 0.852, 0.462);
  gpsUnit.rotation.x = -0.18;
  target.add(gpsUnit);

  for (const s of [-1, 1]) {
    // Open V-stem riser arm rising forward, upward, and outward from bayonet steerer top
    const vStemBase = new THREE.Vector3(s * 0.012, 0.814, 0.312);
    const vPeak = new THREE.Vector3(s * 0.088, 0.848, 0.398);
    const vTopOuter = new THREE.Vector3(s * 0.1885, 0.844, 0.418);

    target.add(
      buildAeroTubeSegment(vStemBase, vPeak, 0.012, 0.034, 0.03, darkPartMat, castShadow),
      buildAeroTubeSegment(vPeak, vTopOuter, 0.013, 0.028, 0.025, darkPartMat, castShadow),
    );

    // Narrow flared race drops (79mm bar reach, 130mm drop, 400mm flared drop width)
    const dropCurve = new THREE.CatmullRomCurve3([
      vTopOuter,
      new THREE.Vector3(s * 0.189, 0.838, 0.497),
      new THREE.Vector3(s * 0.2, 0.714, 0.497),
      new THREE.Vector3(s * 0.2, 0.706, 0.412),
    ]);
    const dropMesh = new THREE.Mesh(
      new THREE.TubeGeometry(dropCurve, 18, 0.0145, 8, false),
      darkPartMat,
    );
    dropMesh.castShadow = castShadow;
    target.add(dropMesh);

    // Upturned STI shifter hood + slim carbon brake lever
    const hood = new THREE.Mesh(new THREE.CapsuleGeometry(0.0165, 0.052, 6, 8), darkPartMat);
    hood.position.set(s * 0.189, 0.864, 0.488);
    hood.rotation.x = 0.26;
    target.add(hood);

    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.092, 0.014), darkPartMat);
    lever.position.set(s * 0.193, 0.786, 0.514);
    lever.rotation.x = 0.14;
    target.add(lever);
  }
}
