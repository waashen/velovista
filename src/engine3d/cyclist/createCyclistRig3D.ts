import * as THREE from 'three';
import type { WheelsetStyle } from '../../types/ride';
import { disposeObject3D } from '../core/disposeObject3D';
import { solveLegIK } from '../kinematics/ikSolver';
import { createHoloReplayMaterial } from '../shaders/holoReplayMaterial';
import { getWheelTireTexture } from '../textures/tireTextures';
import { FRAME_BUILDERS, buildFrameCockpit, type FrameAnchors } from './frames';
import { alignSegmentBetween } from './meshPrimitives';
import { buildRiderAnatomy } from './riderAnatomy';
import type {
  CreateCyclistRigOptions,
  CyclistMaterials,
  CyclistRig3D,
  CyclistRigUpdateState,
} from './types';
import { buildAeroWheel } from './wheels';

function buildCyclistMaterials(options: CreateCyclistRigOptions): CyclistMaterials {
  const { role, ghostStyle = 'holoreplay', bike, wheelset, apparel } = options;
  const isHolo = role === 'ghost' && ghostStyle === 'holoreplay';
  const isRobo = role === 'ghost' && ghostStyle === 'robopacer';
  const castShadow = !isHolo;

  const holoMaterials: THREE.ShaderMaterial[] = [];
  const trackMat = <T extends THREE.Material>(m: T): T => {
    if (m instanceof THREE.ShaderMaterial && m.uniforms?.uTime) {
      holoMaterials.push(m);
    }
    return m;
  };

  const holoPrimary = isHolo ? trackMat(createHoloReplayMaterial(0x0284c7, 0x67e8f9)) : null;
  const holoFrame = isHolo ? trackMat(createHoloReplayMaterial(0x0e7490, 0x38bdf8)) : null;
  const holoHelmet = isHolo ? trackMat(createHoloReplayMaterial(0x38bdf8, 0xe0f2fe)) : null;

  const jerseyColor =
    apparel?.jerseyHex ??
    options.jerseyColor ??
    (role === 'player' ? 0xf97316 : isRobo ? 0x1e293b : 0x0284c7);
  const accentColor =
    bike?.accentHex ??
    options.accentColor ??
    (role === 'player' ? 0x38bdf8 : isRobo ? 0x22d3ee : 0x67e8f9);
  const bibColor = apparel?.bibHex ?? options.bibColor ?? (isRobo ? 0x0f172a : 0x111827);
  const stripeColor = apparel?.stripeHex ?? (isRobo ? 0x22d3ee : 0xf8fafc);

  const frameMat =
    holoFrame ??
    new THREE.MeshStandardMaterial({
      color: bike?.primaryHex ?? (isRobo ? 0x0f172a : role === 'player' ? 0x1e293b : 0x111827),
      roughness: bike?.roughness ?? 0.24,
      metalness: bike?.metalness ?? 0.65,
    });
  const frameAccentMat =
    holoHelmet ??
    new THREE.MeshStandardMaterial({
      color: accentColor,
      roughness: 0.22,
      metalness: 0.55,
      emissive: new THREE.Color(isRobo || bike?.emissiveIntensity ? accentColor : 0x000000),
      emissiveIntensity: bike?.emissiveIntensity ?? (isRobo ? 0.5 : 0),
    });
  const rearCarbonMat =
    holoFrame ??
    new THREE.MeshStandardMaterial({
      color: bike?.secondaryHex ?? 0x111827,
      roughness: 0.26,
      metalness: 0.58,
    });
  const tireTex = isHolo ? undefined : getWheelTireTexture(wheelset?.tireVariant ?? 'black');
  const tireMat =
    holoFrame ??
    new THREE.MeshStandardMaterial({
      color: tireTex ? 0xffffff : 0x0b0f17,
      ...(tireTex ? { map: tireTex } : {}),
      roughness: 0.85,
      metalness: 0.08,
    });
  const rimMat =
    holoFrame ??
    new THREE.MeshStandardMaterial({
      color: wheelset?.rimHex ?? (isRobo ? 0x0f172a : 0x111827),
      roughness: 0.24,
      metalness: 0.65,
    });
  const rimAccentHex = wheelset?.decalHex ?? accentColor;
  const rimAccentMat = new THREE.MeshStandardMaterial({
    color: rimAccentHex,
    emissive: new THREE.Color(rimAccentHex),
    emissiveIntensity: wheelset?.emissiveIntensity ?? (role === 'ghost' ? 1.5 : 0.35),
    roughness: 0.25,
    metalness: 0.5,
  });
  const spokeMat =
    holoFrame ??
    new THREE.MeshStandardMaterial({
      color: wheelset?.spokeHex ?? 0x64748b,
      roughness: 0.42,
      metalness: 0.72,
      transparent: true,
      opacity: 0.55,
    });
  const darkPartMat =
    holoFrame ??
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.5,
      metalness: 0.3,
    });
  const jerseyMat =
    holoPrimary ??
    new THREE.MeshStandardMaterial({
      color: jerseyColor,
      roughness: isRobo ? 0.26 : 0.52,
      metalness: isRobo ? 0.72 : 0.12,
    });
  const bibMat =
    holoPrimary ??
    new THREE.MeshStandardMaterial({
      color: bibColor,
      roughness: isRobo ? 0.3 : 0.68,
      metalness: isRobo ? 0.65 : 0.08,
    });
  const skinMat =
    holoPrimary ??
    new THREE.MeshStandardMaterial({
      color: isRobo ? 0x64748b : 0xd5a182,
      roughness: isRobo ? 0.22 : 0.62,
      metalness: isRobo ? 0.82 : 0.02,
    });
  const sockMat =
    holoHelmet ??
    new THREE.MeshStandardMaterial({
      color: apparel?.sockHex ?? (isRobo ? 0x22d3ee : 0xf8fafc),
      roughness: 0.45,
      metalness: isRobo ? 0.5 : 0.05,
      emissive: isRobo ? new THREE.Color(0x0891b2) : new THREE.Color(0x000000),
      emissiveIntensity: isRobo ? 0.45 : 0,
    });
  const stripeMat =
    holoHelmet ??
    new THREE.MeshStandardMaterial({
      color: stripeColor,
      roughness: 0.42,
      metalness: isRobo ? 0.5 : 0.08,
    });
  const shoeMat =
    holoHelmet ??
    new THREE.MeshStandardMaterial({
      color: apparel?.shoeHex ?? (isRobo ? 0x0f172a : 0xf1f5f9),
      roughness: 0.28,
      metalness: 0.25,
    });
  const helmetMat =
    holoHelmet ??
    new THREE.MeshStandardMaterial({
      color: apparel?.helmetHex ?? (role === 'player' ? 0xf8fafc : isRobo ? 0x334155 : 0xe2e8f0),
      roughness: 0.2,
      metalness: isRobo ? 0.75 : 0.18,
    });
  const visorColor = isHolo ? 0x67e8f9 : (apparel?.visorHex ?? 0x090e1a);
  const visorMat = new THREE.MeshStandardMaterial({
    color: visorColor,
    roughness: 0.08,
    metalness: 0.92,
    emissive: new THREE.Color(
      role === 'ghost'
        ? accentColor
        : apparel?.visorHex && apparel.visorHex !== 0x090e1a
          ? apparel.visorHex
          : 0x000000,
    ),
    emissiveIntensity:
      role === 'ghost' ? 0.35 : apparel?.visorHex && apparel.visorHex !== 0x090e1a ? 0.25 : 0,
  });
  const tailLightMat = new THREE.MeshStandardMaterial({
    color: 0xff2222,
    emissive: new THREE.Color(0xff1111),
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });

  return {
    isHolo,
    isRobo,
    castShadow,
    holoMaterials,
    trackMat,
    frameMat,
    frameAccentMat,
    rearCarbonMat,
    tireMat,
    rimMat,
    rimAccentMat,
    spokeMat,
    darkPartMat,
    jerseyMat,
    bibMat,
    skinMat,
    sockMat,
    stripeMat,
    shoeMat,
    helmetMat,
    visorMat,
    tailLightMat,
  };
}

/**
 * Builds a realistic, articulated 3D pro road cyclist & aero carbon road bike
 * oriented with +Z forward, +Y up from tire contact (y = 0), +X left.
 */
export function createCyclistRig3D(options: CreateCyclistRigOptions): CyclistRig3D {
  const { role, bike, wheelset, apparel } = options;
  const frameStyle = bike?.frameStyle ?? 'aero';
  const wheelStyle: WheelsetStyle = wheelset?.wheelStyle ?? 'deep60';
  const materials = buildCyclistMaterials(options);

  const root = new THREE.Group();
  const leanGroup = new THREE.Group();
  const bikeSwayGroup = new THREE.Group();
  root.add(leanGroup);
  leanGroup.add(bikeSwayGroup);

  // 1. Wheels
  const rearWheel = buildAeroWheel(
    materials.tireMat,
    materials.rimMat,
    materials.rimAccentMat,
    materials.spokeMat,
    materials.darkPartMat,
    true,
    materials.castShadow,
    'rearWheel',
    wheelStyle,
  );
  rearWheel.position.set(0, 0.34, -0.5);
  bikeSwayGroup.add(rearWheel);

  const frontWheel = buildAeroWheel(
    materials.tireMat,
    materials.rimMat,
    materials.rimAccentMat,
    materials.spokeMat,
    materials.darkPartMat,
    false,
    materials.castShadow,
    'frontWheel',
    wheelStyle,
  );
  frontWheel.position.set(0, 0.34, 0.51);
  bikeSwayGroup.add(frontWheel);

  // 2. Frame & Cockpit (tuned for 0.339m tire clearance & 72.5 deg head angle)
  const anchors: FrameAnchors = {
    vBB: new THREE.Vector3(0, 0.275, -0.08),
    vSeatCluster: new THREE.Vector3(0, 0.735, -0.222),
    vSeatTop: new THREE.Vector3(0, 0.87, -0.248),
    vHeadTop: new THREE.Vector3(0, 0.818, 0.324),
    vHeadBot: new THREE.Vector3(0, 0.702, 0.362),
    vStemTip: new THREE.Vector3(0, 0.845, 0.44),
    vRearAxleL: new THREE.Vector3(-0.068, 0.34, -0.5),
    vRearAxleR: new THREE.Vector3(0.068, 0.34, -0.5),
    vFrontAxleL: new THREE.Vector3(-0.052, 0.34, 0.51),
    vFrontAxleR: new THREE.Vector3(0.052, 0.34, 0.51),
  };

  FRAME_BUILDERS[frameStyle]({
    target: bikeSwayGroup,
    bike,
    materials,
    anchors,
  });

  const { crankGroup } = buildFrameCockpit(
    bikeSwayGroup,
    materials,
    anchors.vBB,
    frameStyle,
    anchors,
  );

  // 3. Sculpted Rider Anatomy & Beacon
  const anatomy = buildRiderAnatomy(root, leanGroup, role, materials, apparel);

  // Reusable scratch vectors (zero per-frame GC allocations)
  const vHip = new THREE.Vector3();
  const vKnee = new THREE.Vector3();
  const vAnkle = new THREE.Vector3();
  const vBibEnd = new THREE.Vector3();
  const vBandStart = new THREE.Vector3();
  const vSockTop = new THREE.Vector3();
  const vSh = new THREE.Vector3();
  const vEl = new THREE.Vector3();
  const vHand = new THREE.Vector3();
  const vSleeveEnd = new THREE.Vector3();

  let standFactor = 0;

  const update = (dt: number, state: CyclistRigUpdateState) => {
    const {
      crankAngle,
      wheelAngle,
      cadenceRpm,
      powerW,
      ftpW,
      gradePct,
      leanRad,
      drafting,
      elapsedTime,
    } = state;

    // Spin wheels forward (+Z) and crankset
    frontWheel.rotation.x = wheelAngle;
    rearWheel.rotation.x = wheelAngle;
    crankGroup.rotation.x = crankAngle;

    // Update Fresnel hologram shader uniforms
    for (const mat of materials.holoMaterials) {
      mat.uniforms.uTime.value = elapsedTime;
      mat.uniforms.uDrafting.value = drafting ? 1 : 0;
    }

    // Pulse taillight
    materials.tailLightMat.emissiveIntensity = 1.6 + Math.sin(elapsedTime * 8) * 0.9;

    // Smooth seated ↔ out-of-the-saddle climbing/sprinting transition
    const wantsStand =
      (powerW > ftpW * 1.32 || gradePct > 7.5) && cadenceRpm > 42 && role !== 'ambient';
    standFactor += ((wantsStand ? 1 : 0) - standFactor) * Math.min(1, dt * 4);

    // Bike corner lean + out-of-the-saddle sway
    leanGroup.rotation.z = leanRad;
    bikeSwayGroup.rotation.z = -Math.sin(crankAngle) * 0.085 * standFactor;

    // Hip anchor shifts forward & upward smoothly when standing
    const hipBaseY = 0.9 + 0.12 * standFactor;
    const hipBaseZ = -0.23 + 0.21 * standFactor;
    const rockX = Math.sin(crankAngle) * (0.015 + 0.03 * standFactor);
    anatomy.torsoGroup.position.set(
      rockX * 0.5,
      hipBaseY + Math.sin(crankAngle * 2) * 0.01 * standFactor,
      hipBaseZ,
    );
    anatomy.torsoGroup.rotation.z = -Math.sin(crankAngle) * 0.04 * standFactor;

    // Update arms gripping brake hoods
    for (const arm of anatomy.armJoints) {
      const s = arm.side;
      vSh.set(s * 0.185 + rockX * 0.7, hipBaseY + 0.27 - standFactor * 0.04, hipBaseZ + 0.4);
      vEl.set(s * 0.215 + rockX * 0.35, hipBaseY + 0.09, hipBaseZ + 0.58 - standFactor * 0.08);
      vHand.set(s * 0.194, 0.865, 0.502);
      vSleeveEnd.lerpVectors(vSh, vEl, 0.52);

      alignSegmentBetween(arm.upper, vSh, vEl, 1);
      alignSegmentBetween(arm.sleeve, vSh, vSleeveEnd, 1);
      alignSegmentBetween(arm.forearm, vEl, vHand, 1);
      arm.glove.position.copy(vHand);
    }

    // Update 2-bone IK legs locked 1:1 onto forward-spinning pedals:
    // a = 0 (top, 12 o'clock) -> moves forward (+Z);
    // a = pi/2 (front, 3 o'clock) -> pushes DOWN (-Y);
    // a = pi (bottom, 6 o'clock) -> pulls back (-Z);
    // a = 3*pi/2 (rear, 9 o'clock) -> lifts UP (+Y).
    for (const leg of anatomy.legJoints) {
      const s = leg.side;
      const a = s === -1 ? crankAngle : crankAngle + Math.PI;
      const crankR = 0.172;
      const pedalX = s * 0.125;
      const pedalY = anchors.vBB.y + Math.cos(a) * crankR;
      const pedalZ = anchors.vBB.z + Math.sin(a) * crankR;

      const ankleY = pedalY + 0.055;
      const ankleZ = pedalZ - 0.02;
      const hipX = s * 0.105 + rockX * 0.35;
      const hipY = hipBaseY + Math.sin(a + Math.PI * 0.5) * 0.009;
      const hipZ = hipBaseZ;

      const { kneeY, kneeZ } = solveLegIK(hipY, hipZ, ankleY, ankleZ, 0.43, 0.42);

      vHip.set(hipX, hipY, hipZ);
      vKnee.set(s * 0.118 + rockX * 0.2, kneeY, kneeZ);
      vAnkle.set(pedalX, ankleY, ankleZ);
      vBibEnd.lerpVectors(vHip, vKnee, 0.72);
      vBandStart.lerpVectors(vHip, vKnee, 0.65);
      vSockTop.lerpVectors(vKnee, vAnkle, 0.56);

      alignSegmentBetween(leg.thigh, vHip, vKnee, 1);
      alignSegmentBetween(leg.bibShort, vHip, vBibEnd, 1);
      alignSegmentBetween(leg.band, vBandStart, vBibEnd, 1);
      leg.knee.position.copy(vKnee);
      alignSegmentBetween(leg.calf, vKnee, vAnkle, 1);
      alignSegmentBetween(leg.sock, vSockTop, vAnkle, 1);
      leg.shoe.position.set(pedalX, pedalY + 0.015, pedalZ + 0.035);
      leg.shoe.rotation.x = -Math.cos(a) * 0.16;
    }

    // Floating beacon spin & draft tint
    if (anatomy.beaconGroup && anatomy.beaconMat) {
      anatomy.beaconGroup.position.y = 1.82 + Math.sin(elapsedTime * 3.1) * 0.055;
      anatomy.beaconGroup.rotation.y = elapsedTime * 1.8;
      anatomy.beaconMat.color.setHex(
        drafting ? 0x34d399 : materials.isHolo ? 0x67e8f9 : 0x22d3ee,
      );
    }
  };

  const dispose = () => {
    disposeObject3D(root);
  };

  // Run one initial pose solve immediately
  update(0.016, {
    crankAngle: 0.4,
    wheelAngle: 0,
    cadenceRpm: 88,
    powerW: 165,
    ftpW: 220,
    gradePct: 0,
    leanRad: 0,
    drafting: false,
    elapsedTime: 0,
  });

  return { root, headAnchor: anatomy.headAnchor, update, dispose };
}
