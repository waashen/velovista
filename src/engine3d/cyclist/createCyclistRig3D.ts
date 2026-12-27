import * as THREE from 'three';
import type { WheelsetStyle } from '../../types/ride';
import {
  createRiderPoseBlendState,
  solveRiderPose,
  type RiderPose,
} from '../../core/dynamics/riderPose';
import { resolveRiderStyle } from '../../data/riderStyles';
import { disposeObject3D } from '../core/disposeObject3D';
import { createHoloReplayMaterial } from '../shaders/holoReplayMaterial';
import { getLensEnvMap } from '../textures/lensEnvTexture';
import { getWheelTireTexture } from '../textures/tireTextures';
import { FRAME_BUILDERS, buildFrameCockpit, type FrameAnchors } from './frames';
import { alignLimbBetween, alignOrientedSegment, alignScapulaBlade } from './meshPrimitives';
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
      roughness: isRobo ? 0.26 : 0.62,
      metalness: isRobo ? 0.72 : 0.06,
      side: THREE.DoubleSide,
    });
  const jerseyVertexMat =
    holoPrimary ??
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: isRobo ? 0.26 : 0.64,
      metalness: isRobo ? 0.72 : 0.05,
      side: THREE.DoubleSide,
      vertexColors: true,
    });
  const bibMat =
    holoPrimary ??
    new THREE.MeshStandardMaterial({
      color: bibColor,
      roughness: isRobo ? 0.3 : 0.68,
      metalness: isRobo ? 0.65 : 0.05,
      side: THREE.DoubleSide,
    });
  const bibVertexMat =
    holoPrimary ??
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: isRobo ? 0.3 : 0.68,
      metalness: isRobo ? 0.65 : 0.05,
      side: THREE.DoubleSide,
      vertexColors: true,
    });
  const lensEnv = isHolo ? undefined : getLensEnvMap();
  const baseSkinHex = 0xcf916c;
  const skinMat =
    holoPrimary ??
    (isRobo
      ? new THREE.MeshStandardMaterial({
          color: 0x64748b,
          roughness: 0.22,
          metalness: 0.82,
        })
      : new THREE.MeshPhysicalMaterial({
          color: baseSkinHex,
          roughness: 0.56,
          metalness: 0.01,
          sheen: 0.24,
          sheenRoughness: 0.65,
          sheenColor: new THREE.Color(0xf2b595),
        }));
  const sculptedSkinMat =
    holoPrimary ??
    (isRobo
      ? skinMat
      : new THREE.MeshPhysicalMaterial({
          color: baseSkinHex,
          roughness: 0.56,
          metalness: 0.01,
          sheen: 0.24,
          sheenRoughness: 0.65,
          sheenColor: new THREE.Color(0xf2b595),
          vertexColors: true,
        }));
  const headSkinMat = sculptedSkinMat;
  const sockMat =
    holoHelmet ??
    new THREE.MeshStandardMaterial({
      color: apparel?.sockHex ?? (isRobo ? 0x22d3ee : 0xf8fafc),
      roughness: 0.52,
      metalness: isRobo ? 0.5 : 0.04,
      emissive: isRobo ? new THREE.Color(0x0891b2) : new THREE.Color(0x000000),
      emissiveIntensity: isRobo ? 0.45 : 0,
      side: THREE.DoubleSide,
    });
  const sockVertexMat =
    holoHelmet ??
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.54,
      metalness: isRobo ? 0.5 : 0.04,
      emissive: isRobo ? new THREE.Color(0x0891b2) : new THREE.Color(0x000000),
      emissiveIntensity: isRobo ? 0.45 : 0,
      side: THREE.DoubleSide,
      vertexColors: true,
    });
  const stripeMat =
    holoHelmet ??
    new THREE.MeshStandardMaterial({
      color: stripeColor,
      roughness: 0.48,
      metalness: isRobo ? 0.5 : 0.06,
      side: THREE.DoubleSide,
    });
  const shoeMat =
    holoHelmet ??
    new THREE.MeshStandardMaterial({
      color: apparel?.shoeHex ?? (isRobo ? 0x0f172a : 0xf8fafc),
      roughness: 0.36,
      metalness: 0.12,
    });
  const isLightHelmet = Boolean((apparel?.helmetHex ?? 0x232730) > 0x909090);
  const helmetMat =
    holoHelmet ??
    (isRobo
      ? new THREE.MeshStandardMaterial({
          color: apparel?.helmetHex ?? 0x334155,
          roughness: 0.2,
          metalness: 0.75,
        })
      : new THREE.MeshPhysicalMaterial({
          color: apparel?.helmetHex ?? (role === 'player' ? 0x232730 : 0xe2e8f0),
          roughness: isLightHelmet ? 0.28 : 0.46,
          metalness: 0.08,
          clearcoat: isLightHelmet ? 0.45 : 0.18,
          clearcoatRoughness: isLightHelmet ? 0.16 : 0.34,
          ...(lensEnv ? { envMap: lensEnv, envMapIntensity: 0.45 } : {}),
        }));
  const visorColor = isHolo ? 0x67e8f9 : (apparel?.visorHex ?? 0x18202a);
  const isColoredLens =
    role === 'ghost' || Boolean(apparel?.visorHex && apparel.visorHex !== 0x090e1a && apparel.visorHex !== 0x18202a);
  const visorMat = isHolo
    ? new THREE.MeshStandardMaterial({
        color: visorColor,
        roughness: 0.08,
        metalness: 0.92,
        emissive: new THREE.Color(accentColor),
        emissiveIntensity: 0.35,
        side: THREE.DoubleSide,
      })
    : new THREE.MeshPhysicalMaterial({
        color: visorColor,
        roughness: 0.06,
        metalness: isColoredLens ? 0.4 : 0.28,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        iridescence: isColoredLens ? 0.65 : 0.35,
        iridescenceIOR: 1.38,
        reflectivity: 1.0,
        transparent: true,
        opacity: isColoredLens ? 0.9 : 0.82,
        ...(lensEnv ? { envMap: lensEnv, envMapIntensity: isColoredLens ? 1.75 : 1.35 } : {}),
        emissive: new THREE.Color(isColoredLens ? visorColor : 0x000000),
        emissiveIntensity: role === 'ghost' ? 0.25 : isColoredLens ? 0.12 : 0,
        side: THREE.DoubleSide,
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
    jerseyVertexMat,
    bibMat,
    bibVertexMat,
    skinMat,
    sculptedSkinMat,
    headSkinMat,
    sockMat,
    sockVertexMat,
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
  const riderStyle = options.style ?? resolveRiderStyle();
  const frameStyle = bike?.frameStyle ?? 'aero';
  const wheelStyle: WheelsetStyle = wheelset?.wheelStyle ?? 'deep60';
  const materials = buildCyclistMaterials(options);

  const root = new THREE.Group();
  const leanGroup = new THREE.Group();
  const bikeSwayGroup = new THREE.Group();
  bikeSwayGroup.name = 'bikeSwayGroup';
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

  // 2. Frame & Cockpit (tuned for 0.339m tire clearance, 72.5 deg head angle & style saddle height)
  const saddleCompY = 0.172 - riderStyle.crankLengthM + riderStyle.saddleHeightOffsetM;
  const anchors: FrameAnchors = {
    vBB: new THREE.Vector3(0, 0.275, -0.08),
    vSeatCluster: new THREE.Vector3(0, 0.735, -0.222),
    vSeatTop: new THREE.Vector3(0, 0.87 + saddleCompY, -0.248),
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

  const { crankGroup, pedalR, pedalL } = buildFrameCockpit(
    bikeSwayGroup,
    materials,
    anchors.vBB,
    frameStyle,
    anchors,
    riderStyle.crankLengthM,
    saddleCompY,
  );

  // 3. Sculpted Pro Rider Anatomy & Beacon
  const anatomy = buildRiderAnatomy(root, leanGroup, role, materials, apparel);

  // Reusable scratch vectors (zero per-frame GC allocations)
  const vHip = new THREE.Vector3();
  const vTroch = new THREE.Vector3();
  const vKnee = new THREE.Vector3();
  const vAnkle = new THREE.Vector3();
  const vClavStart = new THREE.Vector3();
  const vAc = new THREE.Vector3();
  const vScapMed = new THREE.Vector3();
  const vScapInf = new THREE.Vector3();
  const vThorDors = new THREE.Vector3();
  const vDeltoidEnd = new THREE.Vector3();
  const vNeckBase = new THREE.Vector3();
  const vNeckTop = new THREE.Vector3();
  const vCollarTop = new THREE.Vector3();
  const vSh = new THREE.Vector3();
  const vEl = new THREE.Vector3();
  const vWrist = new THREE.Vector3();
  const vHand = new THREE.Vector3();

  const poseBlendState = createRiderPoseBlendState();
  let lastPose: RiderPose | null = null;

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
      posture = 'auto',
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

    // Solve pure biomechanics RiderPose using selected pro archetype
    const pose = solveRiderPose(poseBlendState, dt, {
      crankAngle,
      cadenceRpm,
      powerW,
      ftpW,
      gradePct,
      leanRad,
      elapsedTime,
      posture,
      role,
      bbPosition: anchors.vBB,
      style: riderStyle,
    });
    lastPose = pose;

    // Bind bike sway & lean
    leanGroup.rotation.z = pose.leanGroupRotZ;
    bikeSwayGroup.position.x = pose.bikeSwayPosX;
    bikeSwayGroup.rotation.z = pose.bikeRollRad;

    // Bind torso & pelvis pivots
    anatomy.bodyTorsoGroup.position.set(pose.torsoPos.x, pose.torsoPos.y, pose.torsoPos.z);
    anatomy.bodyTorsoGroup.rotation.set(pose.torsoRot.x, pose.torsoRot.y, pose.torsoRot.z);
    anatomy.jerseyTorsoPivot.position.set(pose.torsoPos.x, pose.torsoPos.y, pose.torsoPos.z);
    anatomy.jerseyTorsoPivot.rotation.set(pose.torsoRot.x, pose.torsoRot.y, pose.torsoRot.z);
    anatomy.shortsPelvisPivot.position.set(pose.torsoPos.x, pose.torsoPos.y, pose.torsoPos.z);
    anatomy.shortsPelvisPivot.rotation.set(pose.torsoRot.x, pose.torsoRot.y, pose.torsoRot.z);

    // Drive all 3 disjoint 3-bone spine rigs (body, jersey, shorts) in 1:1 lockstep
    for (const sr of anatomy.spineRigs) {
      sr.lumbarBone.rotation.set(pose.lumbarRot.x, pose.lumbarRot.y, pose.lumbarRot.z);
      sr.thoracicBone.rotation.set(pose.thoracicRot.x, pose.thoracicRot.y, pose.thoracicRot.z);
    }

    if (anatomy.bodyTorso.morphTargetInfluences) {
      anatomy.bodyTorso.morphTargetInfluences[0] = pose.breathMorph;
      anatomy.bodyTorso.morphTargetInfluences[1] = pose.aeroTorsoMorph;
      anatomy.bodyTorso.morphTargetInfluences[2] = pose.uprightTorsoMorph;
    }
    if (anatomy.jerseyShell.morphTargetInfluences) {
      anatomy.jerseyShell.morphTargetInfluences[0] = pose.breathMorph;
      anatomy.jerseyShell.morphTargetInfluences[1] = pose.aeroTorsoMorph;
      anatomy.jerseyShell.morphTargetInfluences[2] = pose.uprightTorsoMorph;
    }

    // Bind articulated cervical neck (C7/T1 -> occiput) + neck-coupled collar + head/helmet/eyewear
    vNeckBase.set(pose.neckBasePos.x, pose.neckBasePos.y, pose.neckBasePos.z);
    vNeckTop.set(pose.neckTopPos.x, pose.neckTopPos.y, pose.neckTopPos.z);
    anatomy.neckBaseJoint.position.copy(vNeckBase);
    alignLimbBetween(anatomy.neckMesh, vNeckBase, vNeckTop, 1);

    vCollarTop.subVectors(vNeckTop, vNeckBase).normalize().multiplyScalar(0.032).add(vNeckBase);
    alignLimbBetween(anatomy.jerseyCollar, vNeckBase, vCollarTop, 1);

    anatomy.headAnchor.position.set(
      pose.headGearWorldPos.x,
      pose.headGearWorldPos.y,
      pose.headGearWorldPos.z,
    );
    anatomy.headAnchor.rotation.set(
      pose.headGearWorldRot.x,
      pose.headGearWorldRot.y,
      pose.headGearWorldRot.z,
    );

    anatomy.headGearAnchor.position.set(
      pose.headGearWorldPos.x,
      pose.headGearWorldPos.y,
      pose.headGearWorldPos.z,
    );
    anatomy.headGearAnchor.rotation.set(
      pose.headGearWorldRot.x,
      pose.headGearWorldRot.y,
      pose.headGearWorldRot.z,
    );

    // Bind 3-bone / 4-joint shoulder complex & arms (hoods, aero-hoods, or drops)
    vThorDors.set(
      pose.thoracicDorsalDir.x,
      pose.thoracicDorsalDir.y,
      pose.thoracicDorsalDir.z,
    );

    for (let i = 0; i < anatomy.armJoints.length; i++) {
      const arm = anatomy.armJoints[i];
      const ap = pose.arms[i];

      vClavStart.set(ap.clavicleStartPos.x, ap.clavicleStartPos.y, ap.clavicleStartPos.z);
      vAc.set(ap.acromionPos.x, ap.acromionPos.y, ap.acromionPos.z);
      vScapMed.set(ap.scapulaMedPos.x, ap.scapulaMedPos.y, ap.scapulaMedPos.z);
      vScapInf.set(ap.scapulaInfPos.x, ap.scapulaInfPos.y, ap.scapulaInfPos.z);
      vSh.set(ap.shoulderPos.x, ap.shoulderPos.y, ap.shoulderPos.z);
      vEl.set(ap.elbowPos.x, ap.elbowPos.y, ap.elbowPos.z);
      vWrist.set(ap.wristPos.x, ap.wristPos.y, ap.wristPos.z);
      vHand.set(ap.handPos.x, ap.handPos.y, ap.handPos.z);

      // Deltoid cap spans AC roof -> through GH socket 22 mm down upper humerus
      vDeltoidEnd.subVectors(vEl, vSh).normalize().multiplyScalar(0.022).add(vSh);

      alignOrientedSegment(arm.body.clavicle, vClavStart, vAc, vThorDors, 1);
      alignScapulaBlade(arm.body.scapula, vScapMed, vAc, vScapInf, vThorDors);
      alignOrientedSegment(arm.body.shoulderCap, vAc, vDeltoidEnd, vThorDors, 1);
      alignLimbBetween(arm.body.upper, vSh, vEl, 1);
      arm.body.elbow.position.copy(vEl);
      alignLimbBetween(arm.body.forearm, vEl, vWrist, 1);
      arm.body.wrist.position.copy(vWrist);
      arm.body.wrist.rotation.set(ap.wristRot.x, ap.wristRot.y, ap.wristRot.z);
      arm.body.hand.position.copy(vHand);
      arm.body.hand.rotation.set(ap.handRot.x, ap.handRot.y, ap.handRot.z);

      alignOrientedSegment(arm.apparel.clavicle, vClavStart, vAc, vThorDors, 1);
      alignScapulaBlade(arm.apparel.scapula, vScapMed, vAc, vScapInf, vThorDors);
      alignOrientedSegment(arm.apparel.shoulderCap, vAc, vDeltoidEnd, vThorDors, 1);
      alignLimbBetween(arm.apparel.sleeve, vSh, vEl, 1);
      arm.apparel.glove.position.copy(vHand);
      arm.apparel.glove.rotation.set(ap.handRot.x, ap.handRot.y, ap.handRot.z);

      if (arm.body.upper.morphTargetInfluences) arm.body.upper.morphTargetInfluences[0] = ap.upperMorph;
      if (arm.apparel.sleeve.morphTargetInfluences) arm.apparel.sleeve.morphTargetInfluences[0] = ap.upperMorph;
      if (arm.body.forearm.morphTargetInfluences) arm.body.forearm.morphTargetInfluences[0] = ap.forearmMorph;
    }

    // Bind legs, cleat rotation & muscle morphs
    for (let i = 0; i < anatomy.legJoints.length; i++) {
      const leg = anatomy.legJoints[i];
      const lp = pose.legs[i];
      const s = leg.side;

      if (s === -1) {
        pedalR.rotation.x = lp.pedalRotX;
      } else {
        pedalL.rotation.x = lp.pedalRotX;
      }

      leg.body.foot.position.set(lp.footPos.x, lp.footPos.y, lp.footPos.z);
      leg.body.foot.rotation.set(lp.footRot.x, lp.footRot.y, lp.footRot.z);
      leg.apparel.shoe.position.set(lp.footPos.x, lp.footPos.y, lp.footPos.z);
      leg.apparel.shoe.rotation.set(lp.footRot.x, lp.footRot.y, lp.footRot.z);

      vHip.set(lp.hipPos.x, lp.hipPos.y, lp.hipPos.z);
      vTroch.set(lp.trochanterPos.x, lp.trochanterPos.y, lp.trochanterPos.z);
      vKnee.set(lp.kneePos.x, lp.kneePos.y, lp.kneePos.z);
      vAnkle.set(lp.anklePos.x, lp.anklePos.y, lp.anklePos.z);

      alignLimbBetween(leg.body.thigh, vHip, vKnee, 1);
      leg.body.knee.position.copy(vKnee);
      alignLimbBetween(leg.body.calf, vKnee, vAnkle, 1);
      leg.body.ankle.position.copy(vAnkle);
      leg.body.ankle.rotation.copy(leg.body.foot.rotation);

      // Bridge acetabulum (HJC) into greater trochanter & rotate hip cap with femur
      leg.apparel.bibHipCap.position.lerpVectors(vHip, vTroch, 0.5);
      leg.apparel.bibHipCap.quaternion.copy(leg.body.thigh.quaternion);
      alignLimbBetween(leg.apparel.bibLeg, vHip, vKnee, 1);
      alignLimbBetween(leg.apparel.bibGripperBand, vHip, vKnee, 1);
      alignLimbBetween(leg.apparel.sock, vKnee, vAnkle, 1);
      leg.apparel.sockAnkle.position.copy(vAnkle);
      leg.apparel.sockAnkle.rotation.copy(leg.apparel.shoe.rotation);

      leg.apparel.sockFootBridge.position.set(
        lp.sockBridgePos.x,
        lp.sockBridgePos.y,
        lp.sockBridgePos.z,
      );
      leg.apparel.sockFootBridge.rotation.copy(leg.apparel.shoe.rotation);

      if (leg.body.thigh.morphTargetInfluences) {
        leg.body.thigh.morphTargetInfluences[0] = lp.quadMorph;
        leg.body.thigh.morphTargetInfluences[1] = lp.hamStretchMorph;
      }
      if (leg.apparel.bibLeg.morphTargetInfluences) {
        leg.apparel.bibLeg.morphTargetInfluences[0] = lp.quadMorph;
        leg.apparel.bibLeg.morphTargetInfluences[1] = lp.hamStretchMorph;
      }
      if (leg.apparel.bibGripperBand.morphTargetInfluences) {
        leg.apparel.bibGripperBand.morphTargetInfluences[0] = lp.quadMorph;
        leg.apparel.bibGripperBand.morphTargetInfluences[1] = lp.hamStretchMorph;
      }
      if (leg.body.calf.morphTargetInfluences) {
        leg.body.calf.morphTargetInfluences[0] = lp.calfContractMorph;
        leg.body.calf.morphTargetInfluences[1] = lp.calfStretchMorph;
      }
      if (leg.apparel.sock.morphTargetInfluences) {
        leg.apparel.sock.morphTargetInfluences[0] = lp.calfContractMorph;
        leg.apparel.sock.morphTargetInfluences[1] = lp.calfStretchMorph;
      }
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

  return {
    root,
    headAnchor: anatomy.headAnchor,
    body: anatomy.bodyGroup,
    apparel: anatomy.apparelGroups,
    update,
    getLastPose: () => lastPose,
    dispose,
  };
}
