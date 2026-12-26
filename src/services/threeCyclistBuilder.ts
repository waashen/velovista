import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GhostVisualStyle } from '../types/ride';
import { solveLegIK } from './cyclistRenderer';

export interface CyclistRigUpdateState {
  crankAngle: number;
  wheelAngle: number;
  cadenceRpm: number;
  powerW: number;
  ftpW: number;
  gradePct: number;
  leanRad: number;
  drafting: boolean;
  elapsedTime: number;
}

export interface CyclistRig3D {
  root: THREE.Group;
  headAnchor: THREE.Object3D;
  update(dt: number, state: CyclistRigUpdateState): void;
  dispose(): void;
}

export interface CreateCyclistRigOptions {
  role: 'player' | 'ghost' | 'ambient';
  ghostStyle?: GhostVisualStyle;
  jerseyColor?: number;
  accentColor?: number;
  bibColor?: number;
}

/**
 * Zwift HoloReplay-inspired GLSL Fresnel hologram shader:
 * translucent core, crisp glowing cyan/emerald rim lighting, animated scanlines.
 */
export function createHoloReplayMaterial(
  colorHex: number = 0x06b6d4,
  rimColorHex: number = 0x67e8f9,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uRimColor: { value: new THREE.Color(rimColorHex) },
      uTime: { value: 0 },
      uDrafting: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;

      void main() {
        vLocalPos = position;
        vNormalView = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uRimColor;
      uniform float uTime;
      uniform float uDrafting;

      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;

      void main() {
        vec3 n = normalize(vNormalView);
        vec3 v = normalize(vViewPos);
        float ndv = clamp(abs(dot(n, v)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 2.1);
        float scan = 0.86 + 0.14 * sin(vLocalPos.y * 52.0 - uTime * 7.0);
        float pulse = 0.92 + 0.08 * sin(uTime * 3.2);

        vec3 baseCol = mix(uColor, vec3(0.05, 0.72, 0.56), uDrafting * 0.65);
        vec3 rimCol = mix(uRimColor, vec3(0.45, 0.98, 0.78), uDrafting * 0.8);

        vec3 finalColor = mix(baseCol, rimCol, fresnel * 0.92) * (1.0 + fresnel * 0.55) * pulse;
        float alpha = clamp(0.24 + fresnel * 0.76, 0.2, 0.94) * scan;

        gl_FragColor = vec4(finalColor, alpha);
      }
    `,
  });
}

const UP_Y = new THREE.Vector3(0, 1, 0);

/** Positions and orients a Y-aligned tube/cylinder mesh between two 3D points. */
function alignSegmentBetween(
  mesh: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiusScale: number = 1,
): void {
  const midX = (a.x + b.x) * 0.5;
  const midY = (a.y + b.y) * 0.5;
  const midZ = (a.z + b.z) * 0.5;
  mesh.position.set(midX, midY, midZ);

  const dir = _tmpDir.subVectors(b, a);
  const len = dir.length();
  if (len < 0.0005) return;
  dir.multiplyScalar(1 / len);
  mesh.quaternion.setFromUnitVectors(UP_Y, dir);
  mesh.scale.set(radiusScale, len, radiusScale);
}

const _tmpDir = new THREE.Vector3();

function buildTubeSegment(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiusA: number,
  radiusB: number,
  material: THREE.Material,
  radialSegments: number = 12,
  castShadow: boolean = true,
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(radiusB, radiusA, 1, radialSegments, 1);
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = castShadow;
  alignSegmentBetween(mesh, a, b, 1);
  return mesh;
}

function buildSculptedLimbGeometry(
  topR: number,
  midR: number,
  botR: number,
  midOffset: number = 0.42,
): THREE.LatheGeometry {
  // Normalized height from y = -0.5 to +0.5 so alignSegmentBetween scales accurately
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.001, -0.5),
    new THREE.Vector2(botR * 0.92, -0.46),
    new THREE.Vector2(botR, -0.35),
    new THREE.Vector2(midR, -0.5 + midOffset),
    new THREE.Vector2(topR * 0.98, 0.34),
    new THREE.Vector2(topR * 0.86, 0.46),
    new THREE.Vector2(0.001, 0.5),
  ];
  return new THREE.LatheGeometry(pts, 16);
}

let cachedTireTex: THREE.CanvasTexture | null | undefined;

/**
 * Generates a high-contrast directional tire tread + sidewall hot-patch texture
 * so wheel spin is unmistakably visible from Chase, Side, and Drone cameras.
 */
function getWheelTireTexture(): THREE.CanvasTexture | null {
  if (cachedTireTex !== undefined) return cachedTireTex;
  if (typeof document === 'undefined') {
    cachedTireTex = null;
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    cachedTireTex = null;
    return null;
  }

  // Dark vulcanized rubber base
  ctx.fillStyle = '#11161f';
  ctx.fillRect(0, 0, 256, 64);

  // Subtle lighter tread bands around the crown (U = circumference)
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 3;
  for (let x = 0; x < 256; x += 16) {
    ctx.beginPath();
    ctx.moveTo(x, 12);
    ctx.lineTo(x + 8, 32);
    ctx.lineTo(x, 52);
    ctx.stroke();
  }

  // Two crisp pro sidewall hot-patch badges opposite each other around circumference
  for (const patchX of [36, 164]) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(patchX, 4, 34, 8);
    ctx.fillRect(patchX, 52, 34, 8);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(patchX + 34, 4, 16, 8);
    ctx.fillRect(patchX + 34, 52, 16, 8);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedTireTex = tex;
  return tex;
}

function buildAeroWheel(
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  accentRimMat: THREE.Material,
  spokeMat: THREE.Material,
  hubMat: THREE.Material,
  isRear: boolean,
  castShadow: boolean,
  name: string,
): THREE.Group {
  const g = new THREE.Group();
  g.name = name;

  // Tire in (Y, Z) plane: rotate torus around Y by 90 deg
  const tireGeo = new THREE.TorusGeometry(0.314, 0.025, 14, 44);
  tireGeo.rotateY(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = castShadow;
  g.add(tire);

  // 60mm deep-section aero carbon rim
  const rimGeo = new THREE.TorusGeometry(0.278, 0.026, 12, 44);
  rimGeo.rotateY(Math.PI / 2);
  rimGeo.scale(0.42, 1, 1);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.castShadow = castShadow;
  g.add(rim);

  // Two opposite 60-degree 3D aero rim decal arcs so spin reads clearly from behind & side
  const decalArc = Math.PI * 0.34;
  const decalGeo = new THREE.TorusGeometry(0.278, 0.0285, 10, 16, decalArc);
  decalGeo.rotateY(Math.PI / 2);
  decalGeo.scale(0.46, 1, 1);
  for (let d = 0; d < 2; d++) {
    const decal = new THREE.Mesh(decalGeo, accentRimMat);
    decal.rotation.x = d * Math.PI;
    g.add(decal);
  }

  // 5 twin-paired aero carbon spoke blades (72-degree spacing prevents 60fps stroboscopic freeze)
  const spokeGeo = new THREE.CylinderGeometry(0.0038, 0.0038, 0.275, 5);
  for (let i = 0; i < 5; i++) {
    const baseAngle = (i / 5) * Math.PI * 2;
    for (const pairOff of [-0.05, 0.05]) {
      const a = baseAngle + pairOff;
      const spoke = new THREE.Mesh(spokeGeo, spokeMat);
      spoke.position.set(0, Math.cos(a) * 0.138, Math.sin(a) * 0.138);
      spoke.rotation.x = a;
      g.add(spoke);
    }
  }

  // Prominent silver Presta valve stem
  const valveGeo = new THREE.CylinderGeometry(0.0035, 0.0035, 0.055, 6);
  const valve = new THREE.Mesh(valveGeo, spokeMat);
  valve.position.set(0, 0.235, 0);
  g.add(valve);

  // Hub
  const hubGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.095, 12);
  hubGeo.rotateZ(Math.PI / 2);
  g.add(new THREE.Mesh(hubGeo, hubMat));

  // Left disc brake rotor (+X is physical left side when facing +Z)
  const rotorGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.004, 18);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, spokeMat);
  rotor.position.x = 0.048;
  g.add(rotor);

  // Right rear cassette (-X is physical right drive side when facing +Z)
  if (isRear) {
    const cassGeo = new THREE.CylinderGeometry(0.03, 0.056, 0.028, 16);
    cassGeo.rotateZ(Math.PI / 2);
    const cass = new THREE.Mesh(cassGeo, spokeMat);
    cass.position.x = -0.042;
    g.add(cass);
  }

  return g;
}

/**
 * Builds a realistic, articulated 3D pro road cyclist & aero carbon road bike
 * oriented with +Z forward, +Y up from tire contact (y = 0), +X right.
 */
export function createCyclistRig3D(options: CreateCyclistRigOptions): CyclistRig3D {
  const { role, ghostStyle = 'holoreplay' } = options;
  const isHolo = role === 'ghost' && ghostStyle === 'holoreplay';
  const isRobo = role === 'ghost' && ghostStyle === 'robopacer';
  const castShadow = !isHolo;

  const root = new THREE.Group();
  const leanGroup = new THREE.Group();
  const bikeSwayGroup = new THREE.Group();
  root.add(leanGroup);
  leanGroup.add(bikeSwayGroup);

  const holoMaterials: THREE.ShaderMaterial[] = [];
  const trackMat = <T extends THREE.Material>(m: T): T => {
    if (m instanceof THREE.ShaderMaterial && m.uniforms?.uTime) {
      holoMaterials.push(m);
    }
    return m;
  };

  // Materials palette
  const holoPrimary = isHolo
    ? trackMat(createHoloReplayMaterial(0x0284c7, 0x67e8f9))
    : null;
  const holoFrame = isHolo
    ? trackMat(createHoloReplayMaterial(0x0e7490, 0x38bdf8))
    : null;
  const holoHelmet = isHolo
    ? trackMat(createHoloReplayMaterial(0x38bdf8, 0xe0f2fe))
    : null;

  const jerseyColor =
    options.jerseyColor ??
    (role === 'player' ? 0xf97316 : isRobo ? 0x1e293b : 0x0284c7);
  const accentColor =
    options.accentColor ??
    (role === 'player' ? 0x38bdf8 : isRobo ? 0x22d3ee : 0x67e8f9);
  const bibColor = options.bibColor ?? (isRobo ? 0x0f172a : 0x111827);

  const frameMat = holoFrame ?? new THREE.MeshStandardMaterial({
    color: isRobo ? 0x0f172a : role === 'player' ? 0x1e293b : 0x111827,
    roughness: 0.24,
    metalness: 0.65,
  });
  const frameAccentMat = holoHelmet ?? new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.22,
    metalness: 0.55,
    emissive: isRobo ? new THREE.Color(accentColor) : new THREE.Color(0x000000),
    emissiveIntensity: isRobo ? 0.5 : 0,
  });
  const tireTex = isHolo ? null : getWheelTireTexture();
  const tireMat = holoFrame ?? new THREE.MeshStandardMaterial({
    color: tireTex ? 0xffffff : 0x0b0f17,
    ...(tireTex ? { map: tireTex } : {}),
    roughness: 0.85,
    metalness: 0.08,
  });
  const rimAccentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: new THREE.Color(accentColor),
    emissiveIntensity: role === 'ghost' ? 1.5 : 0.35,
    roughness: 0.25,
    metalness: 0.5,
  });
  const spokeMat = holoFrame ?? new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.35,
    metalness: 0.85,
  });
  const darkPartMat = holoFrame ?? new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.5,
    metalness: 0.3,
  });
  const jerseyMat = holoPrimary ?? new THREE.MeshStandardMaterial({
    color: jerseyColor,
    roughness: isRobo ? 0.26 : 0.52,
    metalness: isRobo ? 0.72 : 0.12,
  });
  const bibMat = holoPrimary ?? new THREE.MeshStandardMaterial({
    color: bibColor,
    roughness: isRobo ? 0.3 : 0.68,
    metalness: isRobo ? 0.65 : 0.08,
  });
  const skinMat = holoPrimary ?? new THREE.MeshStandardMaterial({
    color: isRobo ? 0x64748b : 0xd5a182,
    roughness: isRobo ? 0.22 : 0.62,
    metalness: isRobo ? 0.82 : 0.02,
  });
  const sockMat = holoHelmet ?? new THREE.MeshStandardMaterial({
    color: isRobo ? 0x22d3ee : 0xf8fafc,
    roughness: 0.45,
    metalness: isRobo ? 0.5 : 0.05,
    emissive: isRobo ? new THREE.Color(0x0891b2) : new THREE.Color(0x000000),
    emissiveIntensity: isRobo ? 0.45 : 0,
  });
  const shoeMat = holoHelmet ?? new THREE.MeshStandardMaterial({
    color: isRobo ? 0x0f172a : 0xf1f5f9,
    roughness: 0.28,
    metalness: 0.25,
  });
  const helmetMat = holoHelmet ?? new THREE.MeshStandardMaterial({
    color: role === 'player' ? 0xf8fafc : isRobo ? 0x334155 : 0xe2e8f0,
    roughness: 0.2,
    metalness: isRobo ? 0.75 : 0.18,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: isHolo ? 0x67e8f9 : 0x090e1a,
    roughness: 0.08,
    metalness: 0.92,
    emissive: role === 'ghost' ? new THREE.Color(accentColor) : new THREE.Color(0x000000),
    emissiveIntensity: role === 'ghost' ? 0.35 : 0,
  });
  const tailLightMat = new THREE.MeshStandardMaterial({
    color: 0xff2222,
    emissive: new THREE.Color(0xff1111),
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });

  // ── 1. WHEELS ──────────────────────────────────────────────────────────
  const rearWheel = buildAeroWheel(
    tireMat,
    frameMat,
    rimAccentMat,
    spokeMat,
    darkPartMat,
    true,
    castShadow,
    'rearWheel',
  );
  rearWheel.position.set(0, 0.34, -0.5);
  bikeSwayGroup.add(rearWheel);

  const frontWheel = buildAeroWheel(
    tireMat,
    frameMat,
    rimAccentMat,
    spokeMat,
    darkPartMat,
    false,
    castShadow,
    'frontWheel',
  );
  frontWheel.position.set(0, 0.34, 0.51);
  bikeSwayGroup.add(frontWheel);

  // ── 2. AERO CARBON FRAME ───────────────────────────────────────────────
  const vBB = new THREE.Vector3(0, 0.275, -0.08);
  const vSeatCluster = new THREE.Vector3(0, 0.73, -0.22);
  const vDropStayJoin = new THREE.Vector3(0, 0.64, -0.19);
  const vSeatTop = new THREE.Vector3(0, 0.87, -0.245);
  const vHeadTop = new THREE.Vector3(0, 0.815, 0.34);
  const vHeadBot = new THREE.Vector3(0, 0.675, 0.39);
  const vStemTip = new THREE.Vector3(0, 0.84, 0.445);
  const vRearAxleL = new THREE.Vector3(-0.068, 0.34, -0.5);
  const vRearAxleR = new THREE.Vector3(0.068, 0.34, -0.5);
  const vFrontAxleL = new THREE.Vector3(-0.052, 0.34, 0.51);
  const vFrontAxleR = new THREE.Vector3(0.052, 0.34, 0.51);

  bikeSwayGroup.add(
    buildTubeSegment(vBB, vHeadBot, 0.029, 0.026, frameMat, 10, castShadow),
    buildTubeSegment(vBB, vSeatCluster, 0.025, 0.021, frameMat, 10, castShadow),
    buildTubeSegment(vSeatCluster, vHeadTop, 0.021, 0.019, frameAccentMat, 10, castShadow),
    buildTubeSegment(vHeadBot, vHeadTop, 0.025, 0.023, frameMat, 10, castShadow),
    buildTubeSegment(vSeatCluster, vSeatTop, 0.016, 0.014, darkPartMat, 8, castShadow),
    buildTubeSegment(vHeadTop, vStemTip, 0.016, 0.015, darkPartMat, 8, castShadow),
    // Rear triangle stays
    buildTubeSegment(vBB, vRearAxleL, 0.014, 0.01, frameMat, 8, castShadow),
    buildTubeSegment(vBB, vRearAxleR, 0.014, 0.01, frameMat, 8, castShadow),
    buildTubeSegment(vDropStayJoin, vRearAxleL, 0.01, 0.0085, frameMat, 8, castShadow),
    buildTubeSegment(vDropStayJoin, vRearAxleR, 0.01, 0.0085, frameMat, 8, castShadow),
    // Aero fork blades
    buildTubeSegment(vHeadBot, vFrontAxleL, 0.018, 0.012, frameMat, 8, castShadow),
    buildTubeSegment(vHeadBot, vFrontAxleR, 0.018, 0.012, frameMat, 8, castShadow),
  );

  // Drop handlebars & hoods (smooth CatmullRomCurve3 per side)
  for (const s of [-1, 1]) {
    const barCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.84, 0.445),
      new THREE.Vector3(s * 0.195, 0.84, 0.445),
      new THREE.Vector3(s * 0.2, 0.835, 0.515),
      new THREE.Vector3(s * 0.2, 0.72, 0.52),
      new THREE.Vector3(s * 0.2, 0.705, 0.415),
    ]);
    const barMesh = new THREE.Mesh(
      new THREE.TubeGeometry(barCurve, 18, 0.0145, 8, false),
      darkPartMat,
    );
    barMesh.castShadow = castShadow;
    bikeSwayGroup.add(barMesh);

    const hood = new THREE.Mesh(new THREE.CapsuleGeometry(0.017, 0.055, 6, 8), darkPartMat);
    hood.position.set(s * 0.2, 0.865, 0.505);
    hood.rotation.x = 0.25;
    bikeSwayGroup.add(hood);
  }

  // Sculpted racing saddle
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.028, 0.24), darkPartMat);
  saddle.position.set(0, 0.88, -0.24);
  saddle.castShadow = castShadow;
  bikeSwayGroup.add(saddle);

  // Varia-style radar taillight on seatpost
  const tailLight = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.06, 0.022), tailLightMat);
  tailLight.position.set(0, 0.79, -0.265);
  bikeSwayGroup.add(tailLight);

  // Water bottle
  const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.034, 0.19, 10), sockMat);
  bottle.position.set(0, 0.44, 0.05);
  bottle.rotation.x = 0.72;
  bikeSwayGroup.add(bottle);

  // Crankset group (-X is physical right drive side when facing +Z)
  const crankGroup = new THREE.Group();
  crankGroup.position.copy(vBB);
  bikeSwayGroup.add(crankGroup);

  const ringGeo = new THREE.CylinderGeometry(0.102, 0.102, 0.008, 24);
  ringGeo.rotateZ(Math.PI / 2);
  const chainring = new THREE.Mesh(ringGeo, darkPartMat);
  chainring.position.x = -0.048;
  crankGroup.add(chainring);

  // Crank arms aligned along Y so crankGroup.rotation.x moves top (+Y) forward (+Z) then DOWN (-Y)
  const crankArmGeo = new THREE.BoxGeometry(0.014, 0.172, 0.026);
  const pedalSpindleGeo = new THREE.BoxGeometry(0.075, 0.018, 0.05);

  const crankR = new THREE.Mesh(crankArmGeo, darkPartMat);
  crankR.position.set(-0.072, 0.086, 0); // straight UP at crankAngle = 0
  crankGroup.add(crankR);

  const pedalR = new THREE.Mesh(pedalSpindleGeo, spokeMat);
  pedalR.position.set(-0.115, 0.172, 0);
  crankGroup.add(pedalR);

  const crankL = new THREE.Mesh(crankArmGeo, darkPartMat);
  crankL.position.set(0.072, -0.086, 0); // straight DOWN at crankAngle = 0
  crankGroup.add(crankL);

  const pedalL = new THREE.Mesh(pedalSpindleGeo, spokeMat);
  pedalL.position.set(0.115, -0.172, 0);
  crankGroup.add(pedalL);

  // ── 3. SCULPTED 3D ATHLETE RIG ─────────────────────────────────────────
  const riderGroup = new THREE.Group();
  leanGroup.add(riderGroup);

  // Torso group pivots around hips
  const torsoGroup = new THREE.Group();
  riderGroup.add(torsoGroup);

  // Pelvis / bib shorts rounded seat
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 12), bibMat);
  pelvis.scale.set(1.12, 0.85, 1.05);
  pelvis.position.set(0, 0.02, -0.01);
  pelvis.castShadow = castShadow;
  torsoGroup.add(pelvis);

  // Lofted athletic torso hull along +Y then pitched forward
  const torsoPts = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.132, 0.04),
    new THREE.Vector2(0.125, 0.18), // narrow waist
    new THREE.Vector2(0.155, 0.35), // lats / ribs
    new THREE.Vector2(0.182, 0.48), // broad shoulders
    new THREE.Vector2(0.14, 0.56),
    new THREE.Vector2(0.001, 0.58),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoPts, 18);
  torsoGeo.scale(1.06, 1, 0.68);
  const torsoMesh = new THREE.Mesh(torsoGeo, jerseyMat);
  torsoMesh.position.set(0, 0.02, -0.01);
  torsoMesh.rotation.x = 0.94; // aerodynamic aggressive road bend forward
  torsoMesh.castShadow = castShadow;
  torsoGroup.add(torsoMesh);

  // Spine/pocket stripe for crisp athletic look
  const stripeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.44, 0.018), sockMat);
  stripeMesh.position.set(0, 0.21, 0.14);
  stripeMesh.rotation.x = 0.94;
  stripeMesh.translateY(0.08);
  torsoGroup.add(stripeMesh);

  // Optional RoboPacer glowing chest core on back
  if (isRobo) {
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.045, 0),
      new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: new THREE.Color(0x22d3ee),
        emissiveIntensity: 2.0,
        roughness: 0.1,
      }),
    );
    core.position.set(0, 0.29, 0.145);
    torsoGroup.add(core);
  }

  // Head + Aero Helmet + Wrap-Around Mirror Visor
  const headAnchor = new THREE.Group();
  headAnchor.position.set(0, 0.39, 0.48);
  torsoGroup.add(headAnchor);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.06, 0.11, 10), skinMat);
  neck.position.set(0, -0.06, -0.05);
  neck.rotation.x = 0.55;
  headAnchor.add(neck);

  const headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.098, 16, 12), skinMat);
  headSphere.scale.set(0.9, 1.02, 1.05);
  headSphere.castShadow = castShadow;
  headAnchor.add(headSphere);

  // Sculpted Kamm-tail aero helmet
  const helmetGeo = new THREE.SphereGeometry(0.112, 18, 14);
  helmetGeo.scale(0.96, 0.86, 1.24);
  const helmet = new THREE.Mesh(helmetGeo, helmetMat);
  helmet.position.set(0, 0.036, -0.015);
  helmet.rotation.x = -0.18;
  helmet.castShadow = castShadow;
  headAnchor.add(helmet);

  // Helmet cyan aero ridge stripe
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.024, 0.24), frameAccentMat);
  ridge.position.set(0, 0.125, -0.025);
  ridge.rotation.x = -0.18;
  headAnchor.add(ridge);

  // Wrap-around dark iridium visor/sunglasses
  const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.094, 0.048, 14, 1, true, -1.0, 2.0), visorMat);
  visor.position.set(0, 0.008, 0.015);
  headAnchor.add(visor);

  // Arms (shoulder -> elbow -> hood)
  const upperArmGeo = buildSculptedLimbGeometry(0.052, 0.048, 0.036, 0.55);
  const forearmGeo = buildSculptedLimbGeometry(0.036, 0.034, 0.025, 0.62);
  const armJoints: Array<{
    side: -1 | 1;
    upper: THREE.Mesh;
    sleeve: THREE.Mesh;
    forearm: THREE.Mesh;
    glove: THREE.Mesh;
  }> = [];

  for (const side of [-1, 1] as const) {
    const upper = new THREE.Mesh(upperArmGeo, skinMat);
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.049, 0.056, 1, 10), jerseyMat);
    const forearm = new THREE.Mesh(forearmGeo, skinMat);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), darkPartMat);
    upper.castShadow = castShadow;
    forearm.castShadow = castShadow;
    riderGroup.add(upper, sleeve, forearm, glove);
    armJoints.push({ side, upper, sleeve, forearm, glove });
  }

  // IK Legs (hip -> knee -> ankle -> road shoe)
  const thighGeo = buildSculptedLimbGeometry(0.088, 0.074, 0.05, 0.48);
  const bibLegGeo = buildSculptedLimbGeometry(0.092, 0.08, 0.066, 0.44);
  const calfGeo = buildSculptedLimbGeometry(0.048, 0.052, 0.03, 0.64);
  const legJoints: Array<{
    side: -1 | 1;
    thigh: THREE.Mesh;
    bibShort: THREE.Mesh;
    band: THREE.Mesh;
    knee: THREE.Mesh;
    calf: THREE.Mesh;
    sock: THREE.Mesh;
    shoe: THREE.Mesh;
  }> = [];

  for (const side of [-1, 1] as const) {
    const thigh = new THREE.Mesh(thighGeo, skinMat);
    const bibShort = new THREE.Mesh(bibLegGeo, bibMat);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.068, 1, 12), frameAccentMat);
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.049, 10, 10), skinMat);
    const calf = new THREE.Mesh(calfGeo, skinMat);
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.04, 1, 10), sockMat);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.058, 0.22), shoeMat);
    shoe.name = side === -1 ? 'shoeRight' : 'shoeLeft';
    thigh.castShadow = castShadow;
    bibShort.castShadow = castShadow;
    calf.castShadow = castShadow;
    shoe.castShadow = castShadow;
    riderGroup.add(thigh, bibShort, band, knee, calf, sock, shoe);
    legJoints.push({ side, thigh, bibShort, band, knee, calf, sock, shoe });
  }

  // ── 4. ZWIFT-STYLE OVERHEAD 3D BEACON (Ghost / Pacer only) ─────────────
  let beaconGroup: THREE.Group | null = null;
  let beaconMat: THREE.MeshBasicMaterial | null = null;
  if (role === 'ghost') {
    beaconGroup = new THREE.Group();
    beaconGroup.position.set(0, 1.85, 0.08);
    beaconMat = new THREE.MeshBasicMaterial({
      color: isHolo ? 0x67e8f9 : 0x22d3ee,
      transparent: true,
      opacity: 0.9,
    });
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 0), beaconMat);
    crystal.scale.set(0.85, 1.35, 0.85);
    beaconGroup.add(crystal);

    const haloGeo = new THREE.TorusGeometry(0.16, 0.012, 8, 24);
    haloGeo.rotateX(Math.PI / 2);
    beaconGroup.add(new THREE.Mesh(haloGeo, beaconMat));
    root.add(beaconGroup);
  }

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
    for (const mat of holoMaterials) {
      mat.uniforms.uTime.value = elapsedTime;
      mat.uniforms.uDrafting.value = drafting ? 1 : 0;
    }

    // Pulse taillight
    tailLightMat.emissiveIntensity = 1.6 + Math.sin(elapsedTime * 8) * 0.9;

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
    torsoGroup.position.set(rockX * 0.5, hipBaseY + Math.sin(crankAngle * 2) * 0.01 * standFactor, hipBaseZ);
    torsoGroup.rotation.z = -Math.sin(crankAngle) * 0.04 * standFactor;

    // Update arms gripping brake hoods
    for (const arm of armJoints) {
      const s = arm.side;
      vSh.set(s * 0.185 + rockX * 0.7, hipBaseY + 0.27 - standFactor * 0.04, hipBaseZ + 0.4);
      vEl.set(s * 0.215 + rockX * 0.35, hipBaseY + 0.09, hipBaseZ + 0.58 - standFactor * 0.08);
      vHand.set(s * 0.2, 0.865, 0.5);
      vSleeveEnd.lerpVectors(vSh, vEl, 0.52);

      alignSegmentBetween(arm.upper, vSh, vEl, 1);
      alignSegmentBetween(arm.sleeve, vSh, vSleeveEnd, 1);
      alignSegmentBetween(arm.forearm, vEl, vHand, 1);
      arm.glove.position.copy(vHand);
    }

    // Update 2-bone IK legs locked 1:1 onto forward-spinning pedals:
    // At a = 0 (top, 12 o'clock) -> moves forward (+Z);
    // at a = pi/2 (front, 3 o'clock) -> pushes DOWN (-Y);
    // at a = pi (bottom, 6 o'clock) -> pulls back (-Z);
    // at a = 3*pi/2 (rear, 9 o'clock) -> lifts UP (+Y).
    for (const leg of legJoints) {
      const s = leg.side;
      const a = s === -1 ? crankAngle : crankAngle + Math.PI;
      const crankR = 0.172;
      const pedalX = s * 0.125;
      const pedalY = vBB.y + Math.cos(a) * crankR;
      const pedalZ = vBB.z + Math.sin(a) * crankR;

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
    if (beaconGroup && beaconMat) {
      beaconGroup.position.y = 1.82 + Math.sin(elapsedTime * 3.1) * 0.055;
      beaconGroup.rotation.y = elapsedTime * 1.8;
      beaconMat.color.setHex(drafting ? 0x34d399 : isHolo ? 0x67e8f9 : 0x22d3ee);
    }
  };

  const dispose = () => {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        geometries.add(obj.geometry);
        if (Array.isArray(obj.material)) obj.material.forEach((m) => materials.add(m));
        else materials.add(obj.material);
      }
    });
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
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

  return { root, headAnchor, update, dispose };
}

/**
 * Loads an external user-provided .GLB / .GLTF road bike or cyclist model,
 * normalizes its height to 1.48m standing on y=0, and hooks up AnimationMixer if present.
 */
export async function loadCustomGlbRig(
  url: string,
  role: 'player' | 'ghost',
): Promise<CyclistRig3D> {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);

  const root = new THREE.Group();
  const model = gltf.scene;

  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const targetHeight = 1.48;
  const maxDim = Math.max(size.y, 0.01);
  const scaleFactor = targetHeight / maxDim;
  model.scale.setScalar(scaleFactor);
  model.position.set(
    -center.x * scaleFactor,
    -box.min.y * scaleFactor,
    -center.z * scaleFactor,
  );

  const holoMat = role === 'ghost' ? createHoloReplayMaterial(0x0284c7, 0x67e8f9) : null;
  model.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = role !== 'ghost';
      child.receiveShadow = role !== 'ghost';
      if (holoMat) child.material = holoMat;
    }
  });

  root.add(model);

  const headAnchor = new THREE.Object3D();
  headAnchor.position.set(0, 1.42, 0.15);
  root.add(headAnchor);

  let mixer: THREE.AnimationMixer | null = null;
  if (gltf.animations && gltf.animations.length > 0) {
    mixer = new THREE.AnimationMixer(model);
    const clip = gltf.animations[0];
    mixer.clipAction(clip).play();
  }

  return {
    root,
    headAnchor,
    update(dt, state) {
      if (mixer) {
        mixer.timeScale = state.cadenceRpm > 5 ? Math.max(0.25, state.cadenceRpm / 85) : 0;
        mixer.update(dt);
      }
      if (holoMat) {
        holoMat.uniforms.uTime.value = state.elapsedTime;
        holoMat.uniforms.uDrafting.value = state.drafting ? 1 : 0;
      }
      root.rotation.z = state.leanRad;
    },
    dispose() {
      mixer?.stopAllAction();
      holoMat?.dispose();
      model.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material?.dispose();
        }
      });
    },
  };
}
