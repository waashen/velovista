import * as THREE from 'three';
import type { WheelsetStyle } from '../../types/ride';
import { disposeObject3D } from '../core/disposeObject3D';
import { solveLegIK } from '../kinematics/ikSolver';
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
      roughness: isRobo ? 0.26 : 0.52,
      metalness: isRobo ? 0.72 : 0.12,
      side: THREE.DoubleSide,
    });
  const bibMat =
    holoPrimary ??
    new THREE.MeshStandardMaterial({
      color: bibColor,
      roughness: isRobo ? 0.3 : 0.68,
      metalness: isRobo ? 0.65 : 0.08,
      side: THREE.DoubleSide,
    });
  const lensEnv = isHolo ? undefined : getLensEnvMap();
  const skinMat =
    holoPrimary ??
    (isRobo
      ? new THREE.MeshStandardMaterial({
          color: 0x64748b,
          roughness: 0.22,
          metalness: 0.82,
        })
      : new THREE.MeshPhysicalMaterial({
          color: 0xd8a084,
          roughness: 0.54,
          metalness: 0.01,
          sheen: 0.22,
          sheenRoughness: 0.68,
          sheenColor: new THREE.Color(0xf5bfa8),
        }));
  const headSkinMat =
    holoPrimary ??
    (isRobo
      ? skinMat
      : new THREE.MeshPhysicalMaterial({
          color: 0xd8a084,
          roughness: 0.54,
          metalness: 0.01,
          sheen: 0.22,
          sheenRoughness: 0.68,
          sheenColor: new THREE.Color(0xf5bfa8),
          vertexColors: true,
        }));
  const sockMat =
    holoHelmet ??
    new THREE.MeshStandardMaterial({
      color: apparel?.sockHex ?? (isRobo ? 0x22d3ee : 0xf8fafc),
      roughness: 0.45,
      metalness: isRobo ? 0.5 : 0.05,
      emissive: isRobo ? new THREE.Color(0x0891b2) : new THREE.Color(0x000000),
      emissiveIntensity: isRobo ? 0.45 : 0,
      side: THREE.DoubleSide,
    });
  const stripeMat =
    holoHelmet ??
    new THREE.MeshStandardMaterial({
      color: stripeColor,
      roughness: 0.42,
      metalness: isRobo ? 0.5 : 0.08,
      side: THREE.DoubleSide,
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
    (isRobo
      ? new THREE.MeshStandardMaterial({
          color: apparel?.helmetHex ?? 0x334155,
          roughness: 0.2,
          metalness: 0.75,
        })
      : new THREE.MeshPhysicalMaterial({
          color: apparel?.helmetHex ?? (role === 'player' ? 0xf8fafc : 0xe2e8f0),
          roughness: 0.18,
          metalness: 0.12,
          clearcoat: 0.85,
          clearcoatRoughness: 0.1,
          ...(lensEnv ? { envMap: lensEnv, envMapIntensity: 0.55 } : {}),
        }));
  const visorColor = isHolo ? 0x67e8f9 : (apparel?.visorHex ?? 0x0f172a);
  const isColoredLens =
    role === 'ghost' || Boolean(apparel?.visorHex && apparel.visorHex !== 0x090e1a);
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
        metalness: 0.35,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        iridescence: 0.65,
        iridescenceIOR: 1.38,
        reflectivity: 1.0,
        ...(lensEnv ? { envMap: lensEnv, envMapIntensity: 1.75 } : {}),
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
    bibMat,
    skinMat,
    headSkinMat,
    sockMat,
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

  // 3. Sculpted Pro Rider Anatomy & Beacon
  const anatomy = buildRiderAnatomy(root, leanGroup, role, materials, apparel);

  // Reusable scratch vectors (zero per-frame GC allocations)
  const vHip = new THREE.Vector3();
  const vKnee = new THREE.Vector3();
  const vAnkle = new THREE.Vector3();
  const vSh = new THREE.Vector3();
  const vEl = new THREE.Vector3();
  const vHand = new THREE.Vector3();
  const vHeadWorld = new THREE.Vector3();

  let standFactor = 0;
  let descentTuckFactor = 0;
  let climbShiftFactor = 0;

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

    // Smooth pro posture blending: flat aero / seated climb / standing sprint / downhill tuck
    const wantsStand =
      (powerW > ftpW * 1.32 || gradePct > 7.5) && cadenceRpm > 42 && role !== 'ambient';
    standFactor += ((wantsStand ? 1 : 0) - standFactor) * Math.min(1, dt * 4);

    const targetTuck =
      gradePct < -3.0 && standFactor < 0.2 ? clamp01((-gradePct - 3.0) / 5.0) : 0;
    descentTuckFactor += (targetTuck - descentTuckFactor) * Math.min(1, dt * 3.5);

    const targetClimbShift =
      gradePct > 3.0 && standFactor < 0.3 ? clamp01((gradePct - 3.0) / 6.0) : 0;
    climbShiftFactor += (targetClimbShift - climbShiftFactor) * Math.min(1, dt * 3);

    // Bike corner lean + rhythmic out-of-the-saddle sway
    leanGroup.rotation.z = leanRad;
    bikeSwayGroup.rotation.z = -Math.sin(crankAngle) * 0.085 * standFactor;

    // Pelvis position & subtle pro spine pitch
    const hipBaseY = 0.888 + 0.095 * standFactor - 0.015 * descentTuckFactor;
    const hipBaseZ =
      -0.236 + 0.022 * climbShiftFactor - 0.024 * descentTuckFactor + 0.195 * standFactor;
    const rockX = Math.sin(crankAngle) * (0.012 + 0.028 * standFactor);

    const torsoPitch =
      0.1 * descentTuckFactor - 0.06 * climbShiftFactor - 0.08 * standFactor;
    const torsoX = rockX * 0.48;
    const torsoY = hipBaseY + Math.sin(crankAngle * 2) * 0.008 * standFactor;
    const torsoZ = hipBaseZ;
    const torsoRoll = -Math.sin(crankAngle) * 0.036 * standFactor;

    anatomy.bodyTorsoGroup.position.set(torsoX, torsoY, torsoZ);
    anatomy.bodyTorsoGroup.rotation.set(torsoPitch, 0, torsoRoll);
    anatomy.jerseyTorsoPivot.position.set(torsoX, torsoY, torsoZ);
    anatomy.jerseyTorsoPivot.rotation.set(torsoPitch, 0, torsoRoll);
    anatomy.shortsPelvisPivot.position.set(torsoX, torsoY, torsoZ);
    anatomy.shortsPelvisPivot.rotation.set(torsoPitch, 0, torsoRoll);

    // Horizon-stabilized head counter-roll & subtle cornering apex gaze (Tom Pidcock style)
    const headRotX = -0.06 - torsoPitch * 0.85;
    const headRotY = -leanRad * 0.45;
    const headRotZ = -leanRad * 0.62;
    anatomy.headAnchor.rotation.set(headRotX, headRotY, headRotZ);

    // Sync detached helmet & eyewear anchor identically to headAnchor inside bodyTorsoGroup
    vHeadWorld.set(0, 0.312, 0.52);
    vHeadWorld.applyEuler(anatomy.bodyTorsoGroup.rotation);
    vHeadWorld.add(anatomy.bodyTorsoGroup.position);
    anatomy.headGearAnchor.position.copy(vHeadWorld);
    anatomy.headGearAnchor.rotation.set(
      torsoPitch + headRotX,
      headRotY,
      torsoRoll + headRotZ,
    );

    // Arms: broad Tour de France shoulder yoke & natural ~30-35 deg soft elbow bend on the hoods
    const cosP = Math.cos(torsoPitch);
    const sinP = Math.sin(torsoPitch);
    const localShY = 0.232;
    const localShZ = 0.448;
    const shOffY = localShY * cosP - localShZ * sinP;
    const shOffZ = localShY * sinP + localShZ * cosP;

    for (const arm of anatomy.armJoints) {
      const s = arm.side;
      vSh.set(
        s * 0.156 + rockX * 0.55,
        hipBaseY + shOffY - 0.018 * descentTuckFactor,
        hipBaseZ + shOffZ,
      );
      vEl.set(
        s * (0.17 - 0.02 * descentTuckFactor + 0.012 * standFactor) + rockX * 0.28,
        0.968 - 0.058 * descentTuckFactor + 0.032 * standFactor,
        0.338 - 0.035 * descentTuckFactor + 0.028 * standFactor,
      );
      vHand.set(s * 0.188, 0.868, 0.502);

      // Bare body arm
      arm.body.shoulderCap.position.copy(vSh);
      alignLimbBetween(arm.body.upper, vSh, vEl, 1);
      arm.body.elbow.position.copy(vEl);
      alignLimbBetween(arm.body.forearm, vEl, vHand, 1);
      arm.body.hand.position.copy(vHand);
      arm.body.hand.rotation.x = 0.18;

      // Separated jersey sleeve, cuff & fingerless glove (identical anchor pair -> zero clipping)
      arm.apparel.shoulderCap.position.copy(vSh);
      alignLimbBetween(arm.apparel.sleeve, vSh, vEl, 1);
      alignLimbBetween(arm.apparel.sleeveCuff, vSh, vEl, 1);
      arm.apparel.glove.position.copy(vHand);
      arm.apparel.glove.rotation.x = 0.18;
    }

    // Legs: true pro Q-factor (+/-0.102m), narrow knee tracking (+/-0.082m), and realistic ankling
    // a = 0 (12 o'clock top) -> forward (+Z); a = pi/2 (3 o'clock front) -> pushes DOWN (-Y)
    for (const leg of anatomy.legJoints) {
      const s = leg.side;
      const a = s === -1 ? crankAngle : crankAngle + Math.PI;
      const crankR = 0.172;
      const pedalX = s * 0.102;
      const pedalY = anchors.vBB.y + Math.cos(a) * crankR;
      const pedalZ = anchors.vBB.z + Math.sin(a) * crankR;

      // Positive pitch = toe down around 1 o'clock (+8.5 deg), slight heel drop past 6 o'clock (-4 deg)
      const shoePitch = Math.cos(a - 0.35) * 0.11 + 0.04;
      const shoePosY = pedalY + 0.012;
      const shoePosZ = pedalZ;

      leg.body.foot.position.set(pedalX, shoePosY, shoePosZ);
      leg.body.foot.rotation.x = shoePitch;
      leg.apparel.shoe.position.set(pedalX, shoePosY, shoePosZ);
      leg.apparel.shoe.rotation.x = shoePitch;

      // Exact rotated ankle cuff socket from shoe local (0, 0.052, -0.095) so sock stays 100% locked
      const cuffY = 0.052;
      const cuffZ = -0.095;
      const ankleY = shoePosY + cuffY * Math.cos(shoePitch) - cuffZ * Math.sin(shoePitch);
      const ankleZ = shoePosZ + cuffY * Math.sin(shoePitch) + cuffZ * Math.cos(shoePitch);

      const hipX = s * 0.092 + rockX * 0.32;
      const hipY = hipBaseY + Math.sin(a + Math.PI * 0.5) * 0.008;
      const hipZ = hipBaseZ;

      const { kneeY, kneeZ } = solveLegIK(hipY, hipZ, ankleY, ankleZ, 0.43, 0.42);
      const kneeX = s * (0.082 + 0.006 * Math.cos(a)) + rockX * 0.18;

      vHip.set(hipX, hipY, hipZ);
      vKnee.set(kneeX, kneeY, kneeZ);
      vAnkle.set(pedalX, ankleY, ankleZ);

      // Bare body leg
      alignLimbBetween(leg.body.thigh, vHip, vKnee, 1);
      leg.body.knee.position.copy(vKnee);
      alignLimbBetween(leg.body.calf, vKnee, vAnkle, 1);

      // Separated bib shorts, hip cap, gripper band, tall aero sock & cuff (identical anchor pair -> zero clipping)
      leg.apparel.bibHipCap.position.copy(vHip);
      alignLimbBetween(leg.apparel.bibLeg, vHip, vKnee, 1);
      alignLimbBetween(leg.apparel.bibGripperBand, vHip, vKnee, 1);
      alignLimbBetween(leg.apparel.sock, vKnee, vAnkle, 1);
      alignLimbBetween(leg.apparel.sockCuff, vKnee, vAnkle, 1);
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
