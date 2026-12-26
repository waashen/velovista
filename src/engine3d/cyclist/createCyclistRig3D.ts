import * as THREE from 'three';
import type { WheelsetStyle } from '../../types/ride';
import { disposeObject3D } from '../core/disposeObject3D';
import { solveArmIK, solveLegIK } from '../kinematics/ikSolver';
import { createHoloReplayMaterial } from '../shaders/holoReplayMaterial';
import { getLensEnvMap } from '../textures/lensEnvTexture';
import { getWheelTireTexture } from '../textures/tireTextures';
import { FRAME_BUILDERS, buildFrameCockpit, type FrameAnchors } from './frames';
import { alignLimbBetween } from './meshPrimitives';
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

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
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

  const { crankGroup, pedalR, pedalL } = buildFrameCockpit(
    bikeSwayGroup,
    materials,
    anchors.vBB,
    frameStyle,
    anchors,
  );

  // 3. Sculpted Pro Rider Anatomy & Beacon
  const anatomy = buildRiderAnatomy(root, leanGroup, role, materials, apparel);

  // Reusable scratch vectors (zero per-frame GC allocations)
  const vHip = new THREE.Vector3();
  const vKnee = new THREE.Vector3();
  const vAnkle = new THREE.Vector3();
  const vAnkleOff = new THREE.Vector3();
  const vSh = new THREE.Vector3();
  const vEl = new THREE.Vector3();
  const vHand = new THREE.Vector3();
  const vPole = new THREE.Vector3();
  const vHeadWorld = new THREE.Vector3();

  let standFactor = 0;
  let descentTuckFactor = 0;
  let climbShiftFactor = 0;
  let offbikeFactor = 0;

  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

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

    // Smooth pro posture blending: auto road-driven or explicit Garage showroom presets
    let targetStand = 0;
    let targetTuck = 0;
    let targetClimb = 0;
    let targetOffbike = 0;

    if (posture === 'cruise') {
      // Relaxed seated hoods
    } else if (posture === 'climb') {
      targetClimb = 1;
    } else if (posture === 'sprint') {
      targetStand = 1;
    } else if (posture === 'tuck') {
      targetTuck = 1;
    } else if (posture === 'offbike') {
      targetOffbike = 1;
    } else {
      const wantsStand =
        (powerW > ftpW * 1.32 || gradePct > 7.5) && cadenceRpm > 42 && role !== 'ambient';
      targetStand = wantsStand ? 1 : 0;
      targetTuck = gradePct < -3.0 && standFactor < 0.2 ? clamp01((-gradePct - 3.0) / 5.0) : 0;
      targetClimb = gradePct > 3.0 && standFactor < 0.3 ? clamp01((gradePct - 3.0) / 6.0) : 0;
    }

    const blend = dt >= 0.5 ? 1 : Math.min(1, dt * 5.5);
    standFactor += (targetStand - standFactor) * blend;
    descentTuckFactor += (targetTuck - descentTuckFactor) * blend;
    climbShiftFactor += (targetClimb - climbShiftFactor) * blend;
    offbikeFactor += (targetOffbike - offbikeFactor) * blend;
    const ob = offbikeFactor;

    // Bike corner lean, out-of-the-saddle sway, or parked alongside rider in off-bike showcase
    const bikeRoll = -Math.sin(crankAngle) * 0.085 * standFactor * (1 - ob) + 0.04 * ob;
    const cosB = Math.cos(bikeRoll);
    const sinB = Math.sin(bikeRoll);
    leanGroup.rotation.z = leanRad * (1 - ob);
    bikeSwayGroup.position.x = -0.24 * ob;
    bikeSwayGroup.rotation.z = bikeRoll;

    // Pelvis position & subtle pro spine pitch (blends cleanly toward upright off-bike stand)
    const hipBaseY = 0.914 + 0.088 * standFactor - 0.015 * descentTuckFactor;
    const hipBaseZ =
      -0.24 + 0.022 * climbShiftFactor - 0.024 * descentTuckFactor + 0.19 * standFactor;
    const rockX = Math.sin(crankAngle) * (0.012 + 0.028 * standFactor) * (1 - ob);

    const rideTorsoPitch =
      0.04 + 0.1 * descentTuckFactor - 0.06 * climbShiftFactor - 0.09 * standFactor;
    const rideTorsoX = rockX * 0.48;
    const rideTorsoY = hipBaseY + Math.sin(crankAngle * 2) * 0.008 * standFactor;
    const rideTorsoZ = hipBaseZ;
    const rideTorsoRoll = -Math.sin(crankAngle) * 0.036 * standFactor;

    const torsoX = lerp(rideTorsoX, 0.32, ob);
    const torsoY = lerp(rideTorsoY, 0.908, ob);
    const torsoZ = lerp(rideTorsoZ, -0.075, ob);
    const torsoPitch = lerp(rideTorsoPitch, -1.07, ob);
    const torsoRoll = lerp(rideTorsoRoll, 0, ob);

    anatomy.bodyTorsoGroup.position.set(torsoX, torsoY, torsoZ);
    anatomy.bodyTorsoGroup.rotation.set(torsoPitch, 0, torsoRoll);
    anatomy.jerseyTorsoPivot.position.set(torsoX, torsoY, torsoZ);
    anatomy.jerseyTorsoPivot.rotation.set(torsoPitch, 0, torsoRoll);
    anatomy.shortsPelvisPivot.position.set(torsoX, torsoY, torsoZ);
    anatomy.shortsPelvisPivot.rotation.set(torsoPitch, 0, torsoRoll);

    // Aerobic ribcage breathing morph target (1:1 synced on bare torso & jersey)
    const ftpNorm = clamp01(powerW / Math.max(100, ftpW));
    const effort = cadenceRpm > 5 ? Math.max(0.35, Math.min(1.55, powerW / Math.max(80, ftpW))) : 0.15;
    const breathRate = 2.2 + 3.2 * ftpNorm;
    const breathW = (0.5 + 0.5 * Math.sin(elapsedTime * breathRate)) * (0.28 + 0.62 * ftpNorm);
    if (anatomy.bodyTorso.morphTargetInfluences) {
      anatomy.bodyTorso.morphTargetInfluences[0] = breathW;
    }
    if (anatomy.jerseyShell.morphTargetInfluences) {
      anatomy.jerseyShell.morphTargetInfluences[0] = breathW;
    }

    // Horizon-stabilized head counter-roll & smooth vertical neck alignment when off-bike
    const headAnchorY = 0.312 - 0.038 * ob;
    const headAnchorZ = 0.52 + 0.022 * ob;
    anatomy.headAnchor.position.set(0, headAnchorY, headAnchorZ);
    anatomy.neckMesh.position.set(0, -0.048 - 0.008 * ob, -0.042 * (1 - ob));
    anatomy.neckMesh.rotation.x = 0.62 * (1 - ob);

    const headRotX = lerp(-0.06 - rideTorsoPitch * 0.85, 1.07, ob);
    const headRotY = lerp(-leanRad * 0.45, -0.08, ob);
    const headRotZ = lerp(-leanRad * 0.62, 0, ob);
    anatomy.headAnchor.rotation.set(headRotX, headRotY, headRotZ);

    // Sync detached helmet & eyewear anchor identically to headAnchor inside bodyTorsoGroup
    vHeadWorld.set(0, headAnchorY, headAnchorZ);
    vHeadWorld.applyEuler(anatomy.bodyTorsoGroup.rotation);
    vHeadWorld.add(anatomy.bodyTorsoGroup.position);
    anatomy.headGearAnchor.position.copy(vHeadWorld);
    anatomy.headGearAnchor.rotation.set(
      torsoPitch + headRotX,
      headRotY,
      torsoRoll + headRotZ,
    );

    // Arms: true glenohumeral socket (u≈0.80), adult 2-bone IK (0.262 / 0.238), hood-locked hands
    const cosP = Math.cos(rideTorsoPitch);
    const sinP = Math.sin(rideTorsoPitch);
    const localShY = 0.214;
    const localShZ = 0.392;
    const shOffY = localShY * cosP - localShZ * sinP;
    const shOffZ = localShY * sinP + localShZ * cosP;

    for (const arm of anatomy.armJoints) {
      const s = arm.side;
      const rShX = s * 0.146 + rockX * 0.55;
      const rShY = hipBaseY + shOffY - 0.018 * descentTuckFactor;
      const rShZ = hipBaseZ + shOffZ;
      vSh.set(
        lerp(rShX, 0.32 + s * 0.144, ob),
        lerp(rShY, 1.352, ob),
        lerp(rShZ, -0.056, ob),
      );

      // Rotate bike-local hood contact (s * 0.198, 0.888, 0.476) by bikeSwayGroup.rotation.z
      const lx = s * 0.198;
      const ly = 0.888;
      const lz = 0.476;
      const rHandX = lx * cosB - ly * sinB;
      const rHandY = lx * sinB + ly * cosB;
      const rHandZ = lz;

      const sHandX = s === 1 ? 0.455 : 0.132;
      const sHandY = s === 1 ? 1.032 : 0.942;
      const sHandZ = s === 1 ? -0.055 : -0.048;
      vHand.set(lerp(rHandX, sHandX, ob), lerp(rHandY, sHandY, ob), lerp(rHandZ, sHandZ, ob));

      const rPoleX = s * (0.2 + 0.16 * standFactor);
      const rPoleY = -0.78;
      const rPoleZ = -0.58;
      const sPoleX = s === 1 ? 0.88 : -0.65;
      const sPoleY = s === 1 ? -0.15 : -0.35;
      const sPoleZ = s === 1 ? -0.35 : -0.68;
      vPole.set(lerp(rPoleX, sPoleX, ob), lerp(rPoleY, sPoleY, ob), lerp(rPoleZ, sPoleZ, ob));
      solveArmIK(vSh, vHand, 0.262, 0.238, vPole, vEl);

      const hRotX = lerp(0.34, s === 1 ? 1.15 : 1.45, ob);
      const hRotY = lerp(s * -0.1, s === 1 ? -0.35 : 0.12, ob);
      const hRotZ = lerp(s * -0.32 + bikeRoll, s === 1 ? 0.45 : 0.16, ob);

      // Bare body arm (axillary bridge sphere tucked medial to vSh; upper arm has integrated deltoid dome)
      arm.body.shoulderCap.position.set(vSh.x - s * 0.012, vSh.y, vSh.z);
      alignLimbBetween(arm.body.upper, vSh, vEl, 1);
      arm.body.elbow.position.copy(vEl);
      alignLimbBetween(arm.body.forearm, vEl, vHand, 1);
      arm.body.hand.position.copy(vHand);
      arm.body.hand.rotation.set(hRotX, hRotY, hRotZ);

      // Separated jersey sleeve (closed deltoid dome) & pebbled fingerless glove
      arm.apparel.shoulderCap.position.set(vSh.x - s * 0.012, vSh.y, vSh.z);
      alignLimbBetween(arm.apparel.sleeve, vSh, vEl, 1);
      arm.apparel.glove.position.copy(vHand);
      arm.apparel.glove.rotation.set(hRotX, hRotY, hRotZ);

      // Dynamic arm contraction (pumps harder when pulling bars opposite the downstroke sprint!)
      const pullPhase = Math.max(0, -s * Math.sin(crankAngle));
      const armW =
        (0.18 + 0.25 * effort + standFactor * (0.35 + 0.55 * pullPhase)) * (1 - ob) +
        0.18 * ob;
      if (arm.body.upper.morphTargetInfluences) arm.body.upper.morphTargetInfluences[0] = armW;
      if (arm.apparel.sleeve.morphTargetInfluences) arm.apparel.sleeve.morphTargetInfluences[0] = armW;
      if (arm.body.forearm.morphTargetInfluences) arm.body.forearm.morphTargetInfluences[0] = armW;
    }

    // Legs: sway-locked pedals, dynamic ~35-38° cleat rotation (heel-drop power drive, toe-down backstroke),
    // clip-free ball-and-socket hip domes, or planted athletic stance on y=0 off-bike
    for (const leg of anatomy.legJoints) {
      const s = leg.side;
      const a = s === -1 ? crankAngle : crankAngle + Math.PI;
      const crankR = 0.172;
      const rawPedalX = s * 0.106;
      const rawPedalY = anchors.vBB.y + Math.cos(a) * crankR + 0.01;
      const rawPedalZ = anchors.vBB.z + Math.sin(a) * crankR;

      // Asymmetric pro ankling pivoting cleanly around the ball-of-foot cleat (0, 0, 0)
      const ankPhase = a - 1.8; // 0 at ~3:25 o'clock power drive
      const rShoePitch =
        0.24 - 0.3 * Math.cos(ankPhase) + 0.05 * Math.sin(2 * ankPhase) + 0.06 * standFactor;

      // Rotate clipless pedal platform with the cleat (cancel crankGroup.rotation.x)
      const targetPedalRotX = lerp(rShoePitch, 0, ob) - crankAngle;
      if (s === -1) {
        pedalR.rotation.x = targetPedalRotX;
      } else {
        pedalL.rotation.x = targetPedalRotX;
      }

      // Rotate bike-local pedal position by bikeSwayGroup.rotation.z so shoes stay locked to pedals
      const rPedalX = rawPedalX * cosB - rawPedalY * sinB;
      const rShoePosY = rawPedalX * sinB + rawPedalY * cosB;

      const pedalX = lerp(rPedalX, 0.32 + s * 0.112, ob);
      const shoePosY = lerp(rShoePosY, 0.008, ob);
      const pedalZ = lerp(rawPedalZ, 0.042, ob);
      const footRotX = lerp(rShoePitch, 0, ob);
      const footRotY = lerp(0, s * 0.1, ob);
      const footRotZ = lerp(bikeRoll, 0, ob);

      leg.body.foot.position.set(pedalX, shoePosY, pedalZ);
      leg.body.foot.rotation.set(footRotX, footRotY, footRotZ);
      leg.apparel.shoe.position.set(pedalX, shoePosY, pedalZ);
      leg.apparel.shoe.rotation.set(footRotX, footRotY, footRotZ);

      // True anatomical talocrural ankle center in shoe local space (0, 0.068, -0.136)
      vAnkleOff.set(0, 0.068, -0.136).applyEuler(leg.body.foot.rotation);
      const ankleX = pedalX + vAnkleOff.x;
      const ankleY = shoePosY + vAnkleOff.y;
      const ankleZ = pedalZ + vAnkleOff.z;

      const hipX = lerp(s * 0.086 + rockX * 0.32, 0.32 + s * 0.094, ob);
      const hipY = lerp(hipBaseY + Math.sin(a + Math.PI * 0.5) * 0.008, 0.908, ob);
      const hipZ = lerp(hipBaseZ, -0.075, ob);

      const { kneeY, kneeZ } = solveLegIK(hipY, hipZ, ankleY, ankleZ, 0.43, 0.42);
      const kneeX = lerp(s * (0.082 + 0.006 * Math.cos(a)) + rockX * 0.18, 0.32 + s * 0.104, ob);

      vHip.set(hipX, hipY, hipZ);
      vKnee.set(kneeX, kneeY, kneeZ);
      vAnkle.set(ankleX, ankleY, ankleZ);

      // Bare body leg + seamless talocrural ankle sphere
      alignLimbBetween(leg.body.thigh, vHip, vKnee, 1);
      leg.body.knee.position.copy(vKnee);
      alignLimbBetween(leg.body.calf, vKnee, vAnkle, 1);
      leg.body.ankle.position.copy(vAnkle);
      leg.body.ankle.rotation.copy(leg.body.foot.rotation);

      // Separated bib shorts (closed hip dome), hip cap, gripper band & seamless sock-ankle-collar bridge
      leg.apparel.bibHipCap.position.copy(vHip);
      alignLimbBetween(leg.apparel.bibLeg, vHip, vKnee, 1);
      alignLimbBetween(leg.apparel.bibGripperBand, vHip, vKnee, 1);
      alignLimbBetween(leg.apparel.sock, vKnee, vAnkle, 1);
      leg.apparel.sockAnkle.position.copy(vAnkle);
      leg.apparel.sockAnkle.rotation.copy(leg.apparel.shoe.rotation);

      vAnkleOff.set(0, 0.052, -0.136).applyEuler(leg.apparel.shoe.rotation);
      leg.apparel.sockFootBridge.position.set(
        pedalX + vAnkleOff.x,
        shoePosY + vAnkleOff.y,
        pedalZ + vAnkleOff.z,
      );
      leg.apparel.sockFootBridge.rotation.copy(leg.apparel.shoe.rotation);

      // Dynamic muscle contraction & stretching synced to pedal phase & ankling plantarflexion
      const quadW =
        Math.pow(Math.max(0, Math.sin(a - 0.15)), 1.25) * (0.55 + 0.55 * effort) * (1 - ob) +
        0.2 * ob;
      const hamStretchW =
        Math.pow(Math.max(0, -Math.sin(a - 0.15)), 1.25) * (0.48 + 0.45 * effort) * (1 - ob);
      const calfContractW =
        Math.pow(Math.max(0, -Math.cos(ankPhase - 0.25)), 1.2) * (0.55 + 0.55 * effort) * (1 - ob) +
        0.22 * ob;
      const calfStretchW =
        Math.pow(Math.max(0, Math.cos(ankPhase)), 1.2) * (0.48 + 0.42 * effort) * (1 - ob);

      if (leg.body.thigh.morphTargetInfluences) {
        leg.body.thigh.morphTargetInfluences[0] = quadW;
        leg.body.thigh.morphTargetInfluences[1] = hamStretchW;
      }
      if (leg.apparel.bibLeg.morphTargetInfluences) {
        leg.apparel.bibLeg.morphTargetInfluences[0] = quadW;
        leg.apparel.bibLeg.morphTargetInfluences[1] = hamStretchW;
      }
      if (leg.apparel.bibGripperBand.morphTargetInfluences) {
        leg.apparel.bibGripperBand.morphTargetInfluences[0] = quadW;
        leg.apparel.bibGripperBand.morphTargetInfluences[1] = hamStretchW;
      }
      if (leg.body.calf.morphTargetInfluences) {
        leg.body.calf.morphTargetInfluences[0] = calfContractW;
        leg.body.calf.morphTargetInfluences[1] = calfStretchW;
      }
      if (leg.apparel.sock.morphTargetInfluences) {
        leg.apparel.sock.morphTargetInfluences[0] = calfContractW;
        leg.apparel.sock.morphTargetInfluences[1] = calfStretchW;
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
    dispose,
  };
}
