import * as THREE from 'three';
import type { WheelsetStyle } from '../../types/ride';
import {
  createRiderPoseBlendState,
  solveRiderPose,
  type RiderPose,
} from '../../core/dynamics/riderPose';
import { resolveBikeFit } from '../../core/dynamics/bikeFitSizing';
import { resolveRiderStyle } from '../../data/riderStyles';
import { disposeObject3D } from '../core/disposeObject3D';
import { createHoloReplayMaterial } from '../shaders/holoReplayMaterial';
import { getLensEnvMap } from '../textures/lensEnvTexture';
import { getPbrMicroMaps } from '../textures/pbrMicroTextures';
import { getWheelTireTexture } from '../textures/tireTextures';
import { FRAME_BUILDERS, buildFrameCockpit, type FrameAnchors } from './frames';
import type { LoadedGlbCharacter } from './glbCharacterLoader';
import type { GlbMappingReport } from './humanoidBoneDriver';
import {
  E_SUP_REST,
  Q_HEAD_REST,
  Q_LEG_REST,
  alignLimbBetween,
  getRestArmDir,
  getRestClavicleDir,
} from './meshPrimitives';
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

  const lycraMaps = !isHolo && !isRobo ? getPbrMicroMaps('lycra') : undefined;
  const bibMaps = !isHolo && !isRobo ? getPbrMicroMaps('bibs') : undefined;
  const sockMaps = !isHolo && !isRobo ? getPbrMicroMaps('ribbedSock') : undefined;
  const carbonMaps = !isHolo ? getPbrMicroMaps('carbon') : undefined;
  const skinMaps = !isHolo && !isRobo ? getPbrMicroMaps('skin') : undefined;

  const frameMat =
    holoFrame ??
    new THREE.MeshStandardMaterial({
      color: bike?.primaryHex ?? (isRobo ? 0x0f172a : role === 'player' ? 0x1e293b : 0x111827),
      roughness: bike?.roughness ?? 0.24,
      metalness: bike?.metalness ?? 0.65,
      ...(carbonMaps && !isRobo
        ? {
            normalMap: carbonMaps.normalMap,
            normalScale: new THREE.Vector2(0.22, 0.22),
            roughnessMap: carbonMaps.roughnessMap,
          }
        : {}),
      envMapIntensity: 1.5,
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
      ...(carbonMaps
        ? {
            normalMap: carbonMaps.normalMap,
            normalScale: new THREE.Vector2(0.36, 0.36),
            roughnessMap: carbonMaps.roughnessMap,
          }
        : {}),
      envMapIntensity: 1.4,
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
      ...(carbonMaps
        ? {
            normalMap: carbonMaps.normalMap,
            normalScale: new THREE.Vector2(0.34, 0.34),
            roughnessMap: carbonMaps.roughnessMap,
          }
        : {}),
      envMapIntensity: 1.45,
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
      envMapIntensity: 1.5,
    });
  const darkPartMat =
    holoFrame ??
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.5,
      metalness: 0.3,
    });
  const jerseySheenColor = new THREE.Color(jerseyColor).lerp(new THREE.Color(0xffffff), 0.35);
  const jerseyMat =
    holoPrimary ??
    (isRobo
      ? new THREE.MeshStandardMaterial({
          color: jerseyColor,
          roughness: 0.26,
          metalness: 0.72,
          envMapIntensity: 1.0,
          side: THREE.DoubleSide,
        })
      : new THREE.MeshPhysicalMaterial({
          color: jerseyColor,
          roughness: lycraMaps ? 0.9 : 0.72,
          metalness: 0.02,
          sheen: 0.36,
          sheenRoughness: 0.76,
          sheenColor: jerseySheenColor,
          ...(lycraMaps
            ? {
                normalMap: lycraMaps.normalMap,
                normalScale: new THREE.Vector2(0.62, 0.62),
                roughnessMap: lycraMaps.roughnessMap,
              }
            : {}),
          envMapIntensity: 0.18,
          side: THREE.DoubleSide,
        }));
  const jerseyVertexMat =
    holoPrimary ??
    (isRobo
      ? new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.26,
          metalness: 0.72,
          envMapIntensity: 1.0,
          side: THREE.DoubleSide,
          vertexColors: true,
        })
      : new THREE.MeshPhysicalMaterial({
          color: 0xffffff,
          roughness: lycraMaps ? 0.9 : 0.74,
          metalness: 0.02,
          sheen: 0.36,
          sheenRoughness: 0.76,
          sheenColor: new THREE.Color(0xe2e8f0),
          ...(lycraMaps
            ? {
                normalMap: lycraMaps.normalMap,
                normalScale: new THREE.Vector2(0.62, 0.62),
                roughnessMap: lycraMaps.roughnessMap,
              }
            : {}),
          envMapIntensity: 0.18,
          side: THREE.DoubleSide,
          vertexColors: true,
        }));
  const bibSheenColor = new THREE.Color(bibColor).lerp(new THREE.Color(0x94a3b8), 0.45);
  const bibMat =
    holoPrimary ??
    (isRobo
      ? new THREE.MeshStandardMaterial({
          color: bibColor,
          roughness: 0.3,
          metalness: 0.65,
          envMapIntensity: 1.0,
          side: THREE.DoubleSide,
        })
      : new THREE.MeshPhysicalMaterial({
          color: bibColor,
          roughness: bibMaps ? 0.94 : 0.78,
          metalness: 0.02,
          sheen: 0.32,
          sheenRoughness: 0.8,
          sheenColor: bibSheenColor,
          ...(bibMaps
            ? {
                normalMap: bibMaps.normalMap,
                normalScale: new THREE.Vector2(0.68, 0.68),
                roughnessMap: bibMaps.roughnessMap,
              }
            : {}),
          envMapIntensity: 0.15,
          side: THREE.DoubleSide,
        }));
  const bibVertexMat =
    holoPrimary ??
    (isRobo
      ? new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.3,
          metalness: 0.65,
          envMapIntensity: 1.0,
          side: THREE.DoubleSide,
          vertexColors: true,
        })
      : new THREE.MeshPhysicalMaterial({
          color: 0xffffff,
          roughness: bibMaps ? 0.94 : 0.78,
          metalness: 0.02,
          sheen: 0.32,
          sheenRoughness: 0.8,
          sheenColor: new THREE.Color(0x94a3b8),
          ...(bibMaps
            ? {
                normalMap: bibMaps.normalMap,
                normalScale: new THREE.Vector2(0.68, 0.68),
                roughnessMap: bibMaps.roughnessMap,
              }
            : {}),
          envMapIntensity: 0.15,
          side: THREE.DoubleSide,
          vertexColors: true,
        }));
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
          ...(skinMaps ? { roughnessMap: skinMaps.roughnessMap } : {}),
          envMapIntensity: 0.22,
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
          ...(skinMaps ? { roughnessMap: skinMaps.roughnessMap } : {}),
          envMapIntensity: 0.22,
          vertexColors: true,
        }));
  const headSkinMat = sculptedSkinMat;
  const sockHex = apparel?.sockHex ?? 0xf8fafc;
  const sockSheenColor = new THREE.Color(sockHex).lerp(new THREE.Color(0xffffff), 0.45);
  const sockMat =
    holoHelmet ??
    (isRobo
      ? new THREE.MeshStandardMaterial({
          color: apparel?.sockHex ?? 0x22d3ee,
          roughness: 0.52,
          metalness: 0.5,
          emissive: new THREE.Color(0x0891b2),
          emissiveIntensity: 0.45,
          side: THREE.DoubleSide,
        })
      : new THREE.MeshPhysicalMaterial({
          color: sockHex,
          roughness: sockMaps ? 0.9 : 0.72,
          metalness: 0.02,
          sheen: 0.4,
          sheenRoughness: 0.74,
          sheenColor: sockSheenColor,
          ...(sockMaps
            ? {
                normalMap: sockMaps.normalMap,
                normalScale: new THREE.Vector2(0.45, 0.45),
                roughnessMap: sockMaps.roughnessMap,
              }
            : {}),
          envMapIntensity: 0.18,
          side: THREE.DoubleSide,
        }));
  const sockVertexMat =
    holoHelmet ??
    (isRobo
      ? new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.54,
          metalness: 0.5,
          emissive: new THREE.Color(0x0891b2),
          emissiveIntensity: 0.45,
          side: THREE.DoubleSide,
          vertexColors: true,
        })
      : new THREE.MeshPhysicalMaterial({
          color: 0xffffff,
          roughness: sockMaps ? 0.9 : 0.74,
          metalness: 0.02,
          sheen: 0.4,
          sheenRoughness: 0.74,
          sheenColor: new THREE.Color(0xf8fafc),
          ...(sockMaps
            ? {
                normalMap: sockMaps.normalMap,
                normalScale: new THREE.Vector2(0.45, 0.45),
                roughnessMap: sockMaps.roughnessMap,
              }
            : {}),
          envMapIntensity: 0.18,
          side: THREE.DoubleSide,
          vertexColors: true,
        }));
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
  const gender = options.gender ?? 'male';
  const riderStyle = options.style ?? resolveRiderStyle();
  const bikeFit = resolveBikeFit(options.bodyFit, riderStyle, gender);
  const frameStyle = bike?.frameStyle ?? 'aero';
  const wheelStyle: WheelsetStyle = wheelset?.wheelStyle ?? 'deep60';
  const materials = buildCyclistMaterials(options);

  const root = new THREE.Group();
  const leanGroup = new THREE.Group();
  const bikeSwayGroup = new THREE.Group();
  bikeSwayGroup.name = 'bikeSwayGroup';
  root.add(leanGroup);
  leanGroup.add(bikeSwayGroup);

  // 1. Wheels (constant 700c rolling radius 0.339m; front axle shifts with frame reach/stack)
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
  rearWheel.position.set(0, 0.34, -0.482);
  bikeSwayGroup.add(rearWheel);

  const deltaFrontCenterM = bikeFit.deltaReachM * 0.85;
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
  frontWheel.position.set(0, 0.34, 0.496 + deltaFrontCenterM);
  bikeSwayGroup.add(frontWheel);

  // 2. Parametric Road Frame & Cockpit (XS–XL, Size M calibrated 1:1 for 180 cm rider on 700c wheels)
  const bbYShift = bikeFit.bbY - 0.268;
  const baseSaddleCompY = 0.172 - riderStyle.crankLengthM + riderStyle.saddleHeightOffsetM;
  const saddleCompY = baseSaddleCompY + bikeFit.saddleDeltaY;
  const saddleY = 0.962 + saddleCompY;
  const saddleZ = -0.029 + bikeFit.saddleDeltaZ;
  const dStack = bikeFit.deltaStackM;
  const dReach = bikeFit.deltaReachM;
  const dStem = bikeFit.deltaStemM;
  const zBarShift = dReach + dStem;
  const anchors: FrameAnchors = {
    vBB: new THREE.Vector3(0, bikeFit.bbY, -0.08),
    vSeatCluster: new THREE.Vector3(
      0,
      0.768 + dStack * 0.8 + bbYShift * 0.6,
      -0.228 - dReach * 0.2,
    ),
    vSeatTop: new THREE.Vector3(
      0,
      0.948 + saddleCompY,
      -0.278 - baseSaddleCompY * 0.2867 + bikeFit.saddleDeltaZ,
    ),
    vHeadTop: new THREE.Vector3(0, 0.82 + dStack + bbYShift, 0.312 + dReach),
    vHeadBot: new THREE.Vector3(0, 0.692 + bbYShift + dStack * 0.55, 0.348 + dReach * 0.85),
    vStemTip: new THREE.Vector3(0, 0.872 + dStack + bbYShift, 0.425 + zBarShift),
    vRearAxleL: new THREE.Vector3(-0.068, 0.34, -0.482),
    vRearAxleR: new THREE.Vector3(0.068, 0.34, -0.482),
    vFrontAxleL: new THREE.Vector3(-0.052, 0.34, 0.496 + deltaFrontCenterM),
    vFrontAxleR: new THREE.Vector3(0.052, 0.34, 0.496 + deltaFrontCenterM),
    barHalfWidthM: bikeFit.barHalfWidthM,
    barReachM: bikeFit.barReachM,
    barDropM: bikeFit.barDropM,
    saddleY,
    saddleZ,
    deltaStackM: dStack,
    deltaReachM: dReach,
    deltaStemM: dStem,
    deltaFrontCenterM,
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
  const anatomy = buildRiderAnatomy(root, leanGroup, role, materials, apparel, {
    thighLengthM: bikeFit.thighLengthM,
    shinLengthM: bikeFit.shinLengthM,
    gender,
  });

  // Reusable scratch vectors (zero per-frame GC allocations)
  const vHip = new THREE.Vector3();
  const vKnee = new THREE.Vector3();
  const vAnkle = new THREE.Vector3();
  const vClavStart = new THREE.Vector3();
  const vAc = new THREE.Vector3();
  const vNeckBase = new THREE.Vector3();
  const vNeckTop = new THREE.Vector3();
  const vSh = new THREE.Vector3();
  const vEl = new THREE.Vector3();
  const vWrist = new THREE.Vector3();
  const vHand = new THREE.Vector3();

  // Zero-GC scratch quaternions & rest vectors for canonical 21-bone humanoid / 8-bone jersey / 5-bone shorts driving
  const restClavR = getRestClavicleDir(-1);
  const restClavL = getRestClavicleDir(1);
  const restArmR = getRestArmDir(-1);
  const restArmL = getRestArmDir(1);
  const qHeadRestInv = Q_HEAD_REST.clone().invert();
  const qLegRestInv = Q_LEG_REST.clone().invert();
  const eScratch = new THREE.Euler(0, 0, 0, 'XYZ');
  const mBasisScratch = new THREE.Matrix4();
  const qTorso = new THREE.Quaternion();
  const qInvTorso = new THREE.Quaternion();
  const qLumbar = new THREE.Quaternion();
  const qThor = new THREE.Quaternion();
  const qThorWorld = new THREE.Quaternion();
  const qInvThor = new THREE.Quaternion();
  const qNeckLocal = new THREE.Quaternion();
  const qNeckWorld = new THREE.Quaternion();
  const qInvNeckWorld = new THREE.Quaternion();
  const qHeadWorld = new THREE.Quaternion();
  const qClavWorld = new THREE.Quaternion();
  const qInvClav = new THREE.Quaternion();
  const qUpperArmWorld = new THREE.Quaternion();
  const qInvUpperArm = new THREE.Quaternion();
  const qElbowWorld = new THREE.Quaternion();
  const qInvElbow = new THREE.Quaternion();
  const qHandWorld = new THREE.Quaternion();
  const qHipLocal = new THREE.Quaternion();
  const qHipWorldAbs = new THREE.Quaternion();
  const qInvHipWorld = new THREE.Quaternion();
  const qShinWorld = new THREE.Quaternion();
  const qKneeLocal = new THREE.Quaternion();
  const qKneeWorldAbs = new THREE.Quaternion();
  const qInvKneeWorld = new THREE.Quaternion();
  const qFootWorld = new THREE.Quaternion();
  const vLiveClav = new THREE.Vector3();
  const vLiveArm = new THREE.Vector3();
  const vLiveFore = new THREE.Vector3();
  const vLiveNeck = new THREE.Vector3();
  const vGhLocal = new THREE.Vector3();
  const vHeadWorld = new THREE.Vector3();
  const vHeadLocal = new THREE.Vector3();
  const vElbowLocal = new THREE.Vector3();
  const vWristLocal = new THREE.Vector3();
  const vHandLocal = new THREE.Vector3();
  const vLegDir = new THREE.Vector3();
  const vLegY = new THREE.Vector3();
  const vLegZ = new THREE.Vector3();
  const vLegX = new THREE.Vector3();
  const vFwd = new THREE.Vector3(0, 0, 1);
  const vKneeLocal = new THREE.Vector3();
  const vAnkleLocal = new THREE.Vector3();
  const vSagFwd = new THREE.Vector3();

  const poseBlendState = createRiderPoseBlendState();
  let lastPose: RiderPose | null = null;
  let activeGlb: LoadedGlbCharacter | null = null;
  let prevWheelAngle: number | null = null;
  let smoothWheelBlur = 0;
  const vGlbHeadLocal = new THREE.Vector3();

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

    // Spin wheels forward (+Z)
    frontWheel.rotation.x = wheelAngle;
    rearWheel.rotation.x = wheelAngle;

    // Crossfade discrete spokes into radial motion-blur disc above 150 RPM to prevent 60 FPS aliasing
    const dWheel = prevWheelAngle !== null ? Math.abs(wheelAngle - prevWheelAngle) : 0;
    prevWheelAngle = wheelAngle;
    const wheelOmega = dt > 1e-4 && dWheel < 20 ? dWheel / dt : 0;
    const wheelRpm = (wheelOmega / (Math.PI * 2)) * 60;
    const targetBlur = Math.max(0, Math.min(1, (wheelRpm - 150) / 150));
    smoothWheelBlur =
      wheelRpm < 1
        ? 0
        : smoothWheelBlur + (targetBlur - smoothWheelBlur) * Math.min(1, dt * 8);
    (frontWheel.userData.setWheelBlur as ((b: number) => void) | undefined)?.(smoothWheelBlur);
    (rearWheel.userData.setWheelBlur as ((b: number) => void) | undefined)?.(smoothWheelBlur);

    // Update Fresnel hologram shader uniforms
    for (const mat of materials.holoMaterials) {
      mat.uniforms.uTime.value = elapsedTime;
      mat.uniforms.uDrafting.value = drafting ? 1 : 0;
    }

    // Pulse taillight
    materials.tailLightMat.emissiveIntensity = 1.6 + Math.sin(elapsedTime * 8) * 0.9;

    // Solve pure biomechanics RiderPose using selected pro archetype & body fit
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
      bikeFit,
    });
    lastPose = pose;
    // Keep crankset locked with legs/pedals during descending corner-coast holds
    crankGroup.rotation.x = pose.effectiveCrankAngle;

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
      anatomy.bodyTorso.morphTargetInfluences[3] = pose.arms[0].upperMorph;
      anatomy.bodyTorso.morphTargetInfluences[4] = pose.arms[1].upperMorph;
    }
    if (anatomy.jerseyShell.morphTargetInfluences) {
      anatomy.jerseyShell.morphTargetInfluences[0] = pose.breathMorph;
      anatomy.jerseyShell.morphTargetInfluences[1] = pose.aeroTorsoMorph;
      anatomy.jerseyShell.morphTargetInfluences[2] = pose.uprightTorsoMorph;
      anatomy.jerseyShell.morphTargetInfluences[3] = pose.arms[0].upperMorph;
      anatomy.jerseyShell.morphTargetInfluences[4] = pose.arms[1].upperMorph;
    }

    // Bind head attachment anchors (hair, ears, helmet, eyewear) in exact lockstep with skinned headBone
    vNeckBase.set(pose.neckBasePos.x, pose.neckBasePos.y, pose.neckBasePos.z);
    vNeckTop.set(pose.neckTopPos.x, pose.neckTopPos.y, pose.neckTopPos.z);
    vHeadWorld.set(pose.headGearWorldPos.x, pose.headGearWorldPos.y, pose.headGearWorldPos.z);

    anatomy.headAnchor.position.copy(vHeadWorld);
    anatomy.headAnchor.rotation.set(
      pose.headGearWorldRot.x,
      pose.headGearWorldRot.y,
      pose.headGearWorldRot.z,
    );

    anatomy.headGearAnchor.position.copy(vHeadWorld);
    anatomy.headGearAnchor.rotation.set(
      pose.headGearWorldRot.x,
      pose.headGearWorldRot.y,
      pose.headGearWorldRot.z,
    );

    // Compute exact thoracic & pelvis world rotations for zero-GC 21-bone humanoid / 8-bone jersey / 5-bone shorts skinning
    qTorso.setFromEuler(eScratch.set(pose.torsoRot.x, pose.torsoRot.y, pose.torsoRot.z, 'XYZ'));
    qInvTorso.copy(qTorso).invert();
    qLumbar.setFromEuler(eScratch.set(pose.lumbarRot.x, pose.lumbarRot.y, pose.lumbarRot.z, 'XYZ'));
    qThor.setFromEuler(eScratch.set(pose.thoracicRot.x, pose.thoracicRot.y, pose.thoracicRot.z, 'XYZ'));
    qThorWorld.copy(qTorso).multiply(qLumbar).multiply(qThor);
    qInvThor.copy(qThorWorld).invert();

    // Drive neckBone (index 7) on both humanoidRig & jerseySpineRig + headBone (index 8) on humanoidRig
    vLiveNeck.subVectors(vNeckTop, vNeckBase).applyQuaternion(qInvThor).normalize();
    qNeckLocal.setFromUnitVectors(E_SUP_REST, vLiveNeck);
    for (const ub of anatomy.upperBodyRigs) {
      ub.neckBone.quaternion.copy(qNeckLocal);
    }

    qNeckWorld.copy(qThorWorld).multiply(qNeckLocal);
    qInvNeckWorld.copy(qNeckWorld).invert();
    qHeadWorld.setFromEuler(
      eScratch.set(pose.headGearWorldRot.x, pose.headGearWorldRot.y, pose.headGearWorldRot.z, 'XYZ'),
    );
    vHeadLocal.subVectors(vHeadWorld, vNeckBase).applyQuaternion(qInvNeckWorld);
    anatomy.humanoidRig.headBone.position.copy(vHeadLocal);
    anatomy.humanoidRig.headBone.quaternion
      .copy(qInvNeckWorld)
      .multiply(qHeadWorld)
      .multiply(qHeadRestInv);

    // Drive unified shoulders/arms/elbows/wrists/hands + separate glove & hand trackers
    for (let i = 0; i < anatomy.armJoints.length; i++) {
      const arm = anatomy.armJoints[i];
      const ap = pose.arms[i];

      vClavStart.set(ap.clavicleStartPos.x, ap.clavicleStartPos.y, ap.clavicleStartPos.z);
      vAc.set(ap.acromionPos.x, ap.acromionPos.y, ap.acromionPos.z);
      vSh.set(ap.shoulderPos.x, ap.shoulderPos.y, ap.shoulderPos.z);
      vEl.set(ap.elbowPos.x, ap.elbowPos.y, ap.elbowPos.z);
      vWrist.set(ap.wristPos.x, ap.wristPos.y, ap.wristPos.z);
      vHand.set(ap.handPos.x, ap.handPos.y, ap.handPos.z);

      const restClavDir = i === 0 ? restClavR : restClavL;
      const restArmDir = i === 0 ? restArmR : restArmL;

      vLiveClav.subVectors(vAc, vClavStart).applyQuaternion(qInvThor).normalize();
      for (const ub of anatomy.upperBodyRigs) {
        const clavBone = i === 0 ? ub.clavicleBoneR : ub.clavicleBoneL;
        const armBone = i === 0 ? ub.upperArmBoneR : ub.upperArmBoneL;
        clavBone.quaternion.setFromUnitVectors(restClavDir, vLiveClav);
        qClavWorld.copy(qThorWorld).multiply(clavBone.quaternion);
        qInvClav.copy(qClavWorld).invert();

        vGhLocal.subVectors(vSh, vClavStart).applyQuaternion(qInvClav);
        armBone.position.copy(vGhLocal);
        vLiveArm.subVectors(vEl, vSh).applyQuaternion(qInvClav).normalize();
        armBone.quaternion.setFromUnitVectors(restArmDir, vLiveArm);
      }

      // Drive elbowBone (9/10), wristBone (11/12) & handBone (19/20) on canonical 21-bone humanoidRig
      const clavBoneBody = i === 0 ? anatomy.humanoidRig.clavicleBoneR : anatomy.humanoidRig.clavicleBoneL;
      const armBoneBody = i === 0 ? anatomy.humanoidRig.upperArmBoneR : anatomy.humanoidRig.upperArmBoneL;
      const elbowBoneBody = i === 0 ? anatomy.humanoidRig.elbowBoneR : anatomy.humanoidRig.elbowBoneL;
      const wristBoneBody = i === 0 ? anatomy.humanoidRig.wristBoneR : anatomy.humanoidRig.wristBoneL;
      const handBoneBody = i === 0 ? anatomy.humanoidRig.handBoneR : anatomy.humanoidRig.handBoneL;

      qClavWorld.copy(qThorWorld).multiply(clavBoneBody.quaternion);
      qUpperArmWorld.copy(qClavWorld).multiply(armBoneBody.quaternion);
      qInvUpperArm.copy(qUpperArmWorld).invert();
      vElbowLocal.subVectors(vEl, vSh).applyQuaternion(qInvUpperArm);
      elbowBoneBody.position.copy(vElbowLocal);
      vLiveFore.subVectors(vWrist, vEl).applyQuaternion(qInvUpperArm).normalize();
      elbowBoneBody.quaternion.setFromUnitVectors(restArmDir, vLiveFore);

      qElbowWorld.copy(qUpperArmWorld).multiply(elbowBoneBody.quaternion);
      qInvElbow.copy(qElbowWorld).invert();
      vWristLocal.subVectors(vWrist, vEl).applyQuaternion(qInvElbow);
      wristBoneBody.position.copy(vWristLocal);
      wristBoneBody.quaternion.identity();

      qHandWorld.setFromEuler(eScratch.set(ap.handRot.x, ap.handRot.y, ap.handRot.z, 'XYZ'));
      vHandLocal.subVectors(vHand, vWrist).applyQuaternion(qInvElbow);
      handBoneBody.position.copy(vHandLocal);
      handBoneBody.quaternion.copy(qInvElbow).multiply(qHandWorld);

      arm.body.hand.position.copy(vHand);
      arm.body.hand.rotation.set(ap.handRot.x, ap.handRot.y, ap.handRot.z);

      arm.apparel.glove.position.copy(vHand);
      arm.apparel.glove.rotation.set(ap.handRot.x, ap.handRot.y, ap.handRot.z);
    }

    // Bind legs: drive HipR/L (13/14) on both humanoidRig & bibShortsRig, KneeR/L (15/16) & AnkleR/L (17/18) on humanoidRig
    vSagFwd.copy(vFwd).applyQuaternion(qInvTorso);
    for (let i = 0; i < anatomy.legJoints.length; i++) {
      const leg = anatomy.legJoints[i];
      const lp = pose.legs[i];
      const s = leg.side;

      if (s === -1) {
        pedalR.rotation.x = lp.pedalRotX;
      } else {
        pedalL.rotation.x = lp.pedalRotX;
      }

      qFootWorld.setFromEuler(eScratch.set(lp.footRot.x, lp.footRot.y, lp.footRot.z, 'XYZ'));

      leg.body.foot.position.set(lp.footPos.x, lp.footPos.y, lp.footPos.z);
      leg.body.foot.rotation.set(lp.footRot.x, lp.footRot.y, lp.footRot.z);
      leg.apparel.shoe.position.set(lp.footPos.x, lp.footPos.y, lp.footPos.z);
      leg.apparel.shoe.rotation.set(lp.footRot.x, lp.footRot.y, lp.footRot.z);

      vHip.set(lp.hipPos.x, lp.hipPos.y, lp.hipPos.z);
      vKnee.set(lp.kneePos.x, lp.kneePos.y, lp.kneePos.z);
      vAnkle.set(lp.anklePos.x, lp.anklePos.y, lp.anklePos.z);

      // HipR/L local basis in pelvisFrame (zero twist, patella tracks forward +Z)
      vLegDir.subVectors(vKnee, vHip).applyQuaternion(qInvTorso).normalize();
      vLegY.copy(vLegDir).negate();
      vLegZ.copy(vSagFwd).addScaledVector(vLegY, -vSagFwd.dot(vLegY));
      if (vLegZ.lengthSq() < 1e-6) vLegZ.set(0, 0, 1);
      vLegZ.normalize();
      vLegX.crossVectors(vLegY, vLegZ).normalize();
      mBasisScratch.makeBasis(vLegX, vLegY, vLegZ);
      qHipLocal.setFromRotationMatrix(mBasisScratch).multiply(qLegRestInv);

      const hHipBone = i === 0 ? anatomy.humanoidRig.hipBoneR : anatomy.humanoidRig.hipBoneL;
      const sHipBone = i === 0 ? anatomy.bibShortsRig.hipBoneR : anatomy.bibShortsRig.hipBoneL;
      const hKneeBone = i === 0 ? anatomy.humanoidRig.kneeBoneR : anatomy.humanoidRig.kneeBoneL;
      const hAnkleBone = i === 0 ? anatomy.humanoidRig.ankleBoneR : anatomy.humanoidRig.ankleBoneL;
      hHipBone.quaternion.copy(qHipLocal);
      sHipBone.quaternion.copy(qHipLocal);

      // KneeR/L world basis mapped relative to Hip world orientation
      qHipWorldAbs.copy(qTorso).multiply(qHipLocal);
      qInvHipWorld.copy(qHipWorldAbs).invert();
      vKneeLocal.subVectors(vKnee, vHip).applyQuaternion(qInvHipWorld);
      hKneeBone.position.copy(vKneeLocal);

      vLegDir.subVectors(vAnkle, vKnee).normalize();
      vLegY.copy(vLegDir).negate();
      vLegZ.copy(vFwd).addScaledVector(vLegY, -vFwd.dot(vLegY));
      if (vLegZ.lengthSq() < 1e-6) vLegZ.set(0, 0, 1);
      vLegZ.normalize();
      vLegX.crossVectors(vLegY, vLegZ).normalize();
      mBasisScratch.makeBasis(vLegX, vLegY, vLegZ);
      qShinWorld.setFromRotationMatrix(mBasisScratch).multiply(qLegRestInv);
      qKneeLocal.copy(qInvHipWorld).multiply(qShinWorld);
      hKneeBone.quaternion.copy(qKneeLocal);

      // AnkleR/L mapped relative to Knee world orientation -> foot tracks shoe/pedal 1:1
      qKneeWorldAbs.copy(qHipWorldAbs).multiply(qKneeLocal);
      qInvKneeWorld.copy(qKneeWorldAbs).invert();
      vAnkleLocal.subVectors(vAnkle, vKnee).applyQuaternion(qInvKneeWorld);
      hAnkleBone.position.copy(vAnkleLocal);
      hAnkleBone.quaternion.copy(qInvKneeWorld).multiply(qFootWorld);

      // Separate socks & shoes
      alignLimbBetween(leg.apparel.sock, vKnee, vAnkle, 1);
      leg.apparel.sockAnkle.position.copy(vAnkle);
      leg.apparel.sockAnkle.rotation.copy(leg.apparel.shoe.rotation);

      leg.apparel.sockFootBridge.position.set(
        lp.sockBridgePos.x,
        lp.sockBridgePos.y,
        lp.sockBridgePos.z,
      );
      leg.apparel.sockFootBridge.rotation.copy(leg.apparel.shoe.rotation);

      // Drive 1:1 muscle morphs across unified bodyTorso (5..12), bibShortsShell (0..3) & socks (0..1)
      if (anatomy.bodyTorso.morphTargetInfluences) {
        const base = i === 0 ? 5 : 7;
        const cBase = i === 0 ? 9 : 11;
        anatomy.bodyTorso.morphTargetInfluences[base] = lp.quadMorph;
        anatomy.bodyTorso.morphTargetInfluences[base + 1] = lp.hamStretchMorph;
        anatomy.bodyTorso.morphTargetInfluences[cBase] = lp.calfContractMorph;
        anatomy.bodyTorso.morphTargetInfluences[cBase + 1] = lp.calfStretchMorph;
      }
      if (anatomy.bibShortsShell.morphTargetInfluences) {
        const base = i === 0 ? 0 : 2;
        anatomy.bibShortsShell.morphTargetInfluences[base] = lp.quadMorph;
        anatomy.bibShortsShell.morphTargetInfluences[base + 1] = lp.hamStretchMorph;
      }
      if (leg.apparel.sock.morphTargetInfluences) {
        leg.apparel.sock.morphTargetInfluences[0] = lp.calfContractMorph;
        leg.apparel.sock.morphTargetInfluences[1] = lp.calfStretchMorph;
      }
    }

    // If a custom retargeted .GLB humanoid character is attached, drive it in lockstep
    if (activeGlb) {
      activeGlb.update(pose);
      if (activeGlb.headBone) {
        activeGlb.headBone.getWorldPosition(vGlbHeadLocal);
        anatomy.riderGroup.worldToLocal(vGlbHeadLocal);
        anatomy.headAnchor.position.copy(vGlbHeadLocal);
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

  const setGlbCharacter = (
    character: LoadedGlbCharacter | null,
    hideProceduralApparel: boolean = true,
    disposePrevious: boolean = true,
  ) => {
    if (activeGlb && activeGlb !== character) {
      anatomy.riderGroup.remove(activeGlb.root);
      if (disposePrevious) {
        activeGlb.dispose();
      }
      activeGlb = null;
    }
    if (character) {
      activeGlb = character;
      anatomy.riderGroup.add(character.root);
      anatomy.bodyGroup.visible = false;
      anatomy.apparelGroups.root.visible = !hideProceduralApparel;
      if (!materials.isHolo && options.apparel) {
        character.applyApparel?.(options.apparel);
      }
      character.setStature(bikeFit.thighLengthM, bikeFit.shinLengthM);
      if (lastPose) {
        character.update(lastPose);
      }
    } else {
      anatomy.bodyGroup.visible = true;
      anatomy.apparelGroups.root.visible = true;
    }
  };

  const dispose = () => {
    if (activeGlb) {
      anatomy.riderGroup.remove(activeGlb.root);
      activeGlb.dispose();
      activeGlb = null;
    }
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

  const rigApi: CyclistRig3D = {
    root,
    headAnchor: anatomy.headAnchor,
    body: anatomy.bodyGroup,
    apparel: anatomy.apparelGroups,
    update,
    getLastPose: () => lastPose,
    setGlbCharacter,
    getGlbReport: (): GlbMappingReport | null => activeGlb?.report ?? null,
    exportCharacterGlb: async (includeApparel: boolean = false) => {
      const { exportCyclistRigToGlb } = await import('./glbCharacterLoader');
      return exportCyclistRigToGlb(rigApi, { includeApparel });
    },
    dispose,
  };

  return rigApi;
}
