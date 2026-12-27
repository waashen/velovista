import * as THREE from 'three';
import { buildAeroTubeSegment, buildTubeSegment } from '../meshPrimitives';
import type { FrameBuilderContext } from './index';

function buildStandardFrame(ctx: FrameBuilderContext, style: 'aero' | 'climber' | 'tron'): void {
  const { target, materials, anchors } = ctx;
  const { frameMat, frameAccentMat, darkPartMat, castShadow } = materials;
  const {
    vBB,
    vSeatCluster,
    vSeatTop,
    vHeadTop,
    vHeadBot,
    vStemTip,
    vRearAxleL,
    vRearAxleR,
    vFrontAxleL,
    vFrontAxleR,
  } = anchors;

  const isAeroProfile = style === 'aero' || style === 'tron';
  const stayJoin = style === 'climber' ? vSeatCluster : new THREE.Vector3(0, 0.632, -0.186);
  const vForkShoulderL = new THREE.Vector3(-0.043, 0.668, 0.364);
  const vForkShoulderR = new THREE.Vector3(0.043, 0.668, 0.364);

  if (isAeroProfile) {
    const dtWidth = style === 'tron' ? 0.022 : 0.019;
    target.add(
      buildAeroTubeSegment(vBB, vHeadBot, dtWidth, 0.056, 0.052, frameMat, castShadow),
      buildAeroTubeSegment(vBB, vSeatCluster, 0.015, 0.046, 0.04, frameMat, castShadow),
      buildAeroTubeSegment(vSeatCluster, vHeadTop, 0.016, 0.038, 0.042, frameAccentMat, castShadow),
      buildAeroTubeSegment(vHeadBot, vHeadTop, 0.016, 0.05, 0.048, frameMat, castShadow),
      buildAeroTubeSegment(vSeatCluster, vSeatTop, 0.011, 0.034, 0.03, darkPartMat, castShadow),
      buildAeroTubeSegment(vHeadTop, vStemTip, 0.014, 0.034, 0.03, darkPartMat, castShadow),
      // Rear triangle stays
      buildAeroTubeSegment(vBB, vRearAxleL, 0.009, 0.03, 0.018, frameMat, castShadow),
      buildAeroTubeSegment(vBB, vRearAxleR, 0.009, 0.03, 0.018, frameMat, castShadow),
      buildAeroTubeSegment(stayJoin, vRearAxleL, 0.007, 0.018, 0.016, frameMat, castShadow),
      buildAeroTubeSegment(stayJoin, vRearAxleR, 0.007, 0.018, 0.016, frameMat, castShadow),
      // Fork crown clearing front tire + bladed fork legs
      buildAeroTubeSegment(vHeadBot, vForkShoulderL, 0.014, 0.042, 0.04, frameMat, castShadow),
      buildAeroTubeSegment(vHeadBot, vForkShoulderR, 0.014, 0.042, 0.04, frameMat, castShadow),
      buildAeroTubeSegment(vForkShoulderL, vFrontAxleL, 0.011, 0.042, 0.024, frameMat, castShadow),
      buildAeroTubeSegment(vForkShoulderR, vFrontAxleR, 0.011, 0.042, 0.024, frameMat, castShadow),
    );
  } else {
    target.add(
      buildTubeSegment(vBB, vHeadBot, 0.021, 0.019, frameMat, 10, castShadow),
      buildTubeSegment(vBB, vSeatCluster, 0.018, 0.016, frameMat, 10, castShadow),
      buildTubeSegment(vSeatCluster, vHeadTop, 0.018, 0.016, frameAccentMat, 10, castShadow),
      buildTubeSegment(vHeadBot, vHeadTop, 0.024, 0.022, frameMat, 10, castShadow),
      buildTubeSegment(vSeatCluster, vSeatTop, 0.015, 0.013, darkPartMat, 8, castShadow),
      buildTubeSegment(vHeadTop, vStemTip, 0.016, 0.014, darkPartMat, 8, castShadow),
      buildTubeSegment(vBB, vRearAxleL, 0.013, 0.009, frameMat, 8, castShadow),
      buildTubeSegment(vBB, vRearAxleR, 0.013, 0.009, frameMat, 8, castShadow),
      buildTubeSegment(stayJoin, vRearAxleL, 0.0095, 0.008, frameMat, 8, castShadow),
      buildTubeSegment(stayJoin, vRearAxleR, 0.0095, 0.008, frameMat, 8, castShadow),
      // Fork crown clearing front tire + slender climbing fork blades
      buildTubeSegment(vHeadBot, vForkShoulderL, 0.016, 0.015, frameMat, 8, castShadow),
      buildTubeSegment(vHeadBot, vForkShoulderR, 0.016, 0.015, frameMat, 8, castShadow),
      buildTubeSegment(vForkShoulderL, vFrontAxleL, 0.016, 0.011, frameMat, 8, castShadow),
      buildTubeSegment(vForkShoulderR, vFrontAxleR, 0.016, 0.011, frameMat, 8, castShadow),
    );
  }

  // Concept Tron-style glowing twin side rails along down tube, seatstays & fork
  if (style === 'tron') {
    for (const s of [-1, 1]) {
      const sideOff = s * 0.024;
      target.add(
        buildTubeSegment(
          new THREE.Vector3(sideOff, vBB.y + 0.02, vBB.z),
          new THREE.Vector3(sideOff * 0.85, vHeadBot.y - 0.01, vHeadBot.z),
          0.0052,
          0.0052,
          frameAccentMat,
          6,
          false,
        ),
        buildTubeSegment(
          new THREE.Vector3(s * 0.016, stayJoin.y, stayJoin.z),
          new THREE.Vector3(s * 0.072, vRearAxleL.y, vRearAxleL.z),
          0.0046,
          0.0046,
          frameAccentMat,
          6,
          false,
        ),
        buildTubeSegment(
          new THREE.Vector3(s * 0.044, vForkShoulderL.y, vForkShoulderL.z),
          new THREE.Vector3(s * 0.056, vFrontAxleL.y, vFrontAxleL.z),
          0.0046,
          0.0046,
          frameAccentMat,
          6,
          false,
        ),
      );
    }
  }

  // Integrated out-front GPS computer on stem tip
  const gpsArm = buildTubeSegment(
    vStemTip,
    new THREE.Vector3(0, 0.85, 0.468),
    0.006,
    0.005,
    darkPartMat,
    6,
    false,
  );
  const gpsUnit = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 0.074), darkPartMat);
  gpsUnit.position.set(0, 0.855, 0.476);
  gpsUnit.rotation.x = -0.18;
  target.add(gpsArm, gpsUnit);

  // Drop handlebars, STI hoods, and brake levers (aligned with Size M Y1Rs CC.Y1 contact points)
  for (const s of [-1, 1]) {
    const barCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.844, 0.418),
      new THREE.Vector3(s * 0.189, 0.844, 0.418),
      new THREE.Vector3(s * 0.189, 0.838, 0.497),
      new THREE.Vector3(s * 0.2, 0.714, 0.497),
      new THREE.Vector3(s * 0.2, 0.706, 0.412),
    ]);
    const barMesh = new THREE.Mesh(
      new THREE.TubeGeometry(barCurve, 18, 0.0145, 8, false),
      darkPartMat,
    );
    barMesh.castShadow = castShadow;
    target.add(barMesh);

    const hood = new THREE.Mesh(new THREE.CapsuleGeometry(0.0165, 0.052, 6, 8), darkPartMat);
    hood.position.set(s * 0.189, 0.864, 0.488);
    hood.rotation.x = 0.25;
    target.add(hood);

    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.09, 0.014), darkPartMat);
    lever.position.set(s * 0.193, 0.786, 0.514);
    lever.rotation.x = 0.14;
    target.add(lever);
  }
}

export function buildAeroFrame(ctx: FrameBuilderContext): void {
  buildStandardFrame(ctx, 'aero');
}

export function buildClimberFrame(ctx: FrameBuilderContext): void {
  buildStandardFrame(ctx, 'climber');
}

export function buildTronFrame(ctx: FrameBuilderContext): void {
  buildStandardFrame(ctx, 'tron');
}
