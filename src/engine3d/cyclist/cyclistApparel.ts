import * as THREE from 'three';
import type { ApparelCatalogItem } from '../../types/ride';
import {
  buildCurvedTorsoGeometry,
  buildCyclistCalfGeometry,
  buildCyclistThighGeometry,
  buildCyclistUpperArmGeometry,
} from './meshPrimitives';
import { UCI_RAINBOW_COLORS, type CyclistApparelGroups, type CyclistMaterials } from './types';

let cachedDossardTex: THREE.Texture | null = null;

/**
 * Shared cached `#1` Tour de France lower-back race number dossard texture.
 * Headless/Node-safe: returns a crisp 1x1 white DataTexture if `document` is unavailable.
 */
function getRaceDossardTexture(): THREE.Texture {
  if (cachedDossardTex) return cachedDossardTex;

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, 128, 96);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, 120, 88);

      // Subtle Tour header bar
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(4, 4, 120, 18);
      ctx.fillStyle = '#facc15';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('VELOVISTA', 64, 13);

      // Bold #1 race numeral
      ctx.fillStyle = '#0f172a';
      ctx.font = '900 58px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('1', 64, 58);

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.userData.shared = true;
      tex.needsUpdate = true;
      cachedDossardTex = tex;
      return tex;
    }
  }

  const data = new Uint8Array([248, 250, 252, 255]);
  const fallback = new THREE.DataTexture(data, 1, 1);
  fallback.userData.shared = true;
  fallback.needsUpdate = true;
  cachedDossardTex = fallback;
  return fallback;
}

export interface ApparelArmRefs {
  side: -1 | 1;
  shoulderCap: THREE.Mesh;
  sleeve: THREE.Mesh;
  sleeveCuff: THREE.Mesh;
  glove: THREE.Group;
}

export interface ApparelLegRefs {
  side: -1 | 1;
  bibHipCap: THREE.Mesh;
  bibLeg: THREE.Mesh;
  bibGripperBand: THREE.Mesh;
  sock: THREE.Mesh;
  sockCuff: THREE.Mesh;
  shoe: THREE.Group;
}

export interface CyclistApparelRefs {
  groups: CyclistApparelGroups;
  jerseyTorsoPivot: THREE.Group;
  shortsPelvisPivot: THREE.Group;
  headGearAnchor: THREE.Group;
  arms: ApparelArmRefs[];
  legs: ApparelLegRefs[];
}

/**
 * Builds a sleek, low-profile cleat-pivoted Tour de France road cycling shoe
 * with carbon sole plate, tapered aero toe box, arched instep, low-cut heel cup,
 * and dual metallic BOA retention dials (+4.5 mm outside the bare anatomical foot).
 */
function buildProRoadShoe(
  side: -1 | 1,
  shoeMat: THREE.Material,
  darkPartMat: THREE.Material,
  accentMat: THREE.Material,
  castShadow: boolean,
): THREE.Group {
  const shoe = new THREE.Group();
  shoe.name = side === -1 ? 'shoeRight' : 'shoeLeft';

  // Thin stiff carbon sole centered directly on pedal spindle (0, 0, 0)
  const sole = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.01, 0.214), darkPartMat);
  sole.position.set(0, -0.005, -0.025);
  shoe.add(sole);

  // Seamless low-profile upper shell wrapping bare foot with ~4.5mm clearance
  const toe = new THREE.Mesh(new THREE.SphereGeometry(0.0345, 14, 10), shoeMat);
  toe.scale.set(0.94, 0.58, 1.38);
  toe.position.set(0, 0.015, 0.044);
  toe.castShadow = castShadow;
  shoe.add(toe);

  const midfoot = new THREE.Mesh(new THREE.CylinderGeometry(0.0315, 0.0345, 0.114, 14), shoeMat);
  midfoot.rotation.x = Math.PI / 2 - 0.08;
  midfoot.scale.set(0.96, 1, 0.72);
  midfoot.position.set(0, 0.025, -0.028);
  midfoot.castShadow = castShadow;
  shoe.add(midfoot);

  const heelCup = new THREE.Mesh(new THREE.SphereGeometry(0.0325, 14, 10), shoeMat);
  heelCup.scale.set(0.86, 0.98, 1.0);
  heelCup.position.set(0, 0.029, -0.107);
  heelCup.castShadow = castShadow;
  shoe.add(heelCup);

  // Dual outer-instep BOA dials (side = -1 right shoe -> outboard is -X)
  const dialGeo = new THREE.CylinderGeometry(0.0082, 0.0082, 0.0075, 10);
  dialGeo.rotateZ(Math.PI / 2);
  for (const [dy, dz] of [
    [0.038, -0.048],
    [0.029, -0.012],
  ]) {
    const dial = new THREE.Mesh(dialGeo, accentMat);
    dial.position.set(side * 0.031, dy, dz);
    shoe.add(dial);
  }

  return shoe;
}

/** Builds a sleek fingerless aero cycling mitt wrapping the bare hand palm (+2.5 mm). */
function buildFingerlessGlove(
  side: -1 | 1,
  gloveMat: THREE.Material,
  stripeMat: THREE.Material,
): THREE.Group {
  const glove = new THREE.Group();
  glove.name = side === -1 ? 'gloveRight' : 'gloveLeft';

  const dorsal = new THREE.Mesh(new THREE.CapsuleGeometry(0.017, 0.026, 6, 10), gloveMat);
  dorsal.rotation.x = Math.PI / 2 - 0.15;
  dorsal.scale.set(0.92, 1, 1.15);
  glove.add(dorsal);

  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.0185, 0.018, 0.014, 12), stripeMat);
  cuff.rotation.x = Math.PI / 2 - 0.15;
  cuff.position.set(0, 0.002, -0.018);
  glove.add(cuff);

  return glove;
}

/**
 * Builds the cyclist's standalone wearable apparel hierarchy (`cyclistApparel`)
 * organized into independently toggleable/swappable sub-groups:
 * `jersey`, `shorts`, `socks`, `shoes`, `gloves`, `helmet`, and `eyewear`.
 *
 * Every garment loft evaluates the exact same parametric limb/torso cross-section
 * over its sub-slice `[tStart, tEnd]` plus `+3.8..5.5 mm` radial clearance so zero
 * skin clips through fabric under any pedaling or sprinting posture.
 */
export function buildCyclistApparel(
  role: 'player' | 'ghost' | 'ambient',
  materials: CyclistMaterials,
  helmetGroup: THREE.Group,
  eyewearGroup: THREE.Group,
  apparel?: ApparelCatalogItem,
): CyclistApparelRefs {
  const {
    isHolo,
    isRobo,
    castShadow,
    jerseyMat,
    bibMat,
    stripeMat,
    frameAccentMat,
    sockMat,
    shoeMat,
    darkPartMat,
    spokeMat,
  } = materials;

  const root = new THREE.Group();
  root.name = 'cyclistApparel';

  const jersey = new THREE.Group();
  jersey.name = 'apparelJersey';
  const shorts = new THREE.Group();
  shorts.name = 'apparelShorts';
  const socks = new THREE.Group();
  socks.name = 'apparelSocks';
  const shoes = new THREE.Group();
  shoes.name = 'apparelShoes';
  const gloves = new THREE.Group();
  gloves.name = 'apparelGloves';

  // Mirror headAnchor inside apparel.root so hiding apparel hides helmet & eyewear too
  const headGearAnchor = new THREE.Group();
  headGearAnchor.name = 'apparelHeadGearAnchor';
  headGearAnchor.add(helmetGroup, eyewearGroup);

  root.add(jersey, shorts, socks, shoes, gloves, headGearAnchor);

  // --- 1. JERSEY (torso shell with 3 rear pockets, collar, rainbow bands, #1 dossard, long aero sleeves) ---
  const jerseyTorsoPivot = new THREE.Group();
  jerseyTorsoPivot.name = 'jerseyTorsoPivot';
  jersey.add(jerseyTorsoPivot);

  const jerseyShell = new THREE.Mesh(
    buildCurvedTorsoGeometry({
      sliceStart: 0.06,
      sliceEnd: 0.985,
      radialInflate: 0.0055,
      closeEnds: false,
      includePockets: true,
    }),
    jerseyMat,
  );
  jerseyShell.name = 'jerseyShell';
  jerseyShell.castShadow = castShadow;
  jerseyTorsoPivot.add(jerseyShell);

  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.054, 0.064, 0.026, 18, 1, true),
    apparel?.rainbowBands ? jerseyMat : stripeMat,
  );
  collar.name = 'jerseyCollar';
  collar.position.set(0, 0.246, 0.468);
  collar.rotation.x = 0.62;
  jerseyTorsoPivot.add(collar);

  if (apparel?.rainbowBands && !isHolo) {
    UCI_RAINBOW_COLORS.forEach((hex, idx) => {
      const u0 = 0.44 + (idx / 5) * 0.25;
      const u1 = 0.44 + ((idx + 1) / 5) * 0.25;
      const bandGeo = buildCurvedTorsoGeometry({
        sliceStart: u0,
        sliceEnd: u1,
        radialInflate: 0.0085,
        closeEnds: false,
        includePockets: false,
      });
      const bandMat = new THREE.MeshStandardMaterial({
        color: hex,
        roughness: 0.44,
        metalness: 0.08,
        side: THREE.DoubleSide,
      });
      jerseyTorsoPivot.add(new THREE.Mesh(bandGeo, bandMat));
    });
  } else {
    const stripeGeo = buildCurvedTorsoGeometry({
      sliceStart: 0.5,
      sliceEnd: 0.6,
      radialInflate: 0.0082,
      closeEnds: false,
      includePockets: false,
    });
    jerseyTorsoPivot.add(new THREE.Mesh(stripeGeo, stripeMat));
  }

  // Lower-back #1 Tour de France race number dossard (player only, non-holo)
  // Built as a curved dorsal patch outside the 3-pocket lower-back contour (u = 0.14..0.34)
  if (role === 'player' && !isHolo) {
    const dossardMat = new THREE.MeshStandardMaterial({
      map: getRaceDossardTexture(),
      roughness: 0.72,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const dossardGeo = new THREE.BufferGeometry();
    const dCols = 8;
    const dRows = 6;
    const dPos: number[] = [];
    const dUv: number[] = [];
    const dIdx: number[] = [];
    const uMin = 0.15;
    const uMax = 0.36;
    const thSpan = 0.42; // radians around dorsal center (theta = PI/2)

    const pPrev = new THREE.Vector3();
    const pNext = new THREE.Vector3();
    const tang = new THREE.Vector3();
    const dors = new THREE.Vector3();
    const sideV = new THREE.Vector3(1, 0, 0);
    const sp = (u: number) =>
      new THREE.Vector3(0, 0.245 * u + Math.sin(u * Math.PI) * 0.044, 0.475 * u - Math.sin(u * Math.PI) * 0.012);

    for (let r = 0; r <= dRows; r++) {
      const v = r / dRows; // 0 = bottom (lower back), 1 = top (mid back)
      const u = uMin + (uMax - uMin) * v;
      const center = sp(u);
      pPrev.copy(sp(Math.max(0, u - 0.02)));
      pNext.copy(sp(Math.min(1, u + 0.02)));
      tang.subVectors(pNext, pPrev).normalize();
      dors.crossVectors(tang, sideV).normalize();

      const halfX = u < 0.22 ? 0.124 - (u / 0.22) * 0.01 : 0.114 + Math.sin(Math.min(1, ((u - 0.22) / 0.6) / 0.9) * Math.PI * 0.54) * 0.054;
      const pocketSwell = Math.exp(-Math.pow((u - 0.25) / 0.095, 2)) * 0.014;
      const baseDepth = 0.088 + Math.sin(Math.min(1, u / 0.78) * Math.PI * 0.78) * 0.032;
      const yR = baseDepth * 0.96 + pocketSwell + 0.011; // 5.5mm jersey + 5.5mm proud of pockets
      const xR = halfX + 0.011;

      for (let c = 0; c <= dCols; c++) {
        const uu = c / dCols;
        // Chase camera behind rider (-Z looking +Z) has +X on viewer LEFT and -X on viewer RIGHT
        const theta = Math.PI * 0.5 + (uu - 0.5) * 2 * thSpan;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        dPos.push(center.x + cosT * xR, center.y + dors.y * sinT * yR, center.z + dors.z * sinT * yR);
        dUv.push(uu, v);
      }
    }
    const dStride = dCols + 1;
    for (let r = 0; r < dRows; r++) {
      for (let c = 0; c < dCols; c++) {
        const a = r * dStride + c;
        const b = a + 1;
        const d0 = a + dStride;
        const d1 = d0 + 1;
        // Outward CCW winding: (-X) x tangent = +dorsalAxis
        dIdx.push(a, b, d0, b, d1, d0);
      }
    }
    dossardGeo.setAttribute('position', new THREE.Float32BufferAttribute(dPos, 3));
    dossardGeo.setAttribute('uv', new THREE.Float32BufferAttribute(dUv, 2));
    dossardGeo.setIndex(dIdx);
    dossardGeo.computeVertexNormals();

    const dossard = new THREE.Mesh(dossardGeo, dossardMat);
    dossard.name = 'raceDossard';
    jerseyTorsoPivot.add(dossard);
  }

  // Optional RoboPacer glowing core on upper back
  if (isRobo) {
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.042, 0),
      new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: new THREE.Color(0x22d3ee),
        emissiveIntensity: 2.0,
        roughness: 0.1,
      }),
    );
    core.position.set(0, 0.272, 0.292);
    jerseyTorsoPivot.add(core);
  }

  // --- 2. BIB SHORTS (waist overlap tucked inside jersey, pelvis/glute shell, zero-clip thigh sub-slices) ---
  const shortsPelvisPivot = new THREE.Group();
  shortsPelvisPivot.name = 'shortsPelvisPivot';
  shorts.add(shortsPelvisPivot);

  const bibWaistShell = new THREE.Mesh(
    buildCurvedTorsoGeometry({
      sliceStart: 0.0,
      sliceEnd: 0.14,
      radialInflate: 0.0038,
      closeEnds: false,
      includePockets: false,
    }),
    bibMat,
  );
  bibWaistShell.name = 'bibWaistShell';
  bibWaistShell.castShadow = castShadow;
  shortsPelvisPivot.add(bibWaistShell);

  const bibPelvisShell = new THREE.Mesh(new THREE.SphereGeometry(0.118, 16, 12), bibMat);
  bibPelvisShell.name = 'bibPelvisShell';
  bibPelvisShell.scale.set(1.12, 0.88, 1.12);
  bibPelvisShell.position.set(0, 0.008, 0.006);
  bibPelvisShell.castShadow = castShadow;
  shortsPelvisPivot.add(bibPelvisShell);

  for (const s of [-1, 1]) {
    const bibGlute = new THREE.Mesh(new THREE.SphereGeometry(0.084, 14, 12), bibMat);
    bibGlute.name = s === -1 ? 'bibGluteR' : 'bibGluteL';
    bibGlute.scale.set(0.95, 0.94, 1.04);
    bibGlute.position.set(s * 0.056, 0.002, -0.02);
    bibGlute.castShadow = castShadow;
    shortsPelvisPivot.add(bibGlute);
  }

  // --- 3. ARMS: LONG 80% AERO SLEEVES, CUFF BANDS & FINGERLESS GLOVES ---
  const sleeveGeo = buildCyclistUpperArmGeometry(0.0045, 0, 0.8, false);
  const sleeveCuffGeo = buildCyclistUpperArmGeometry(0.0053, 0.755, 0.805, false);
  const gloveMat = isHolo
    ? darkPartMat
    : new THREE.MeshStandardMaterial({
        color: apparel?.bibHex ?? 0x0f172a,
        roughness: 0.62,
        metalness: 0.08,
      });

  const arms: ApparelArmRefs[] = [];
  for (const side of [-1, 1] as const) {
    const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.049, 14, 10), jerseyMat);
    shoulderCap.name = side === -1 ? 'jerseyShoulderR' : 'jerseyShoulderL';
    shoulderCap.scale.set(0.9, 0.94, 1.06);
    shoulderCap.castShadow = castShadow;

    const sleeve = new THREE.Mesh(sleeveGeo, jerseyMat);
    sleeve.name = side === -1 ? 'sleeveRight' : 'sleeveLeft';
    sleeve.castShadow = castShadow;

    const sleeveCuff = new THREE.Mesh(sleeveCuffGeo, stripeMat);
    sleeveCuff.name = side === -1 ? 'sleeveCuffRight' : 'sleeveCuffLeft';

    const glove = buildFingerlessGlove(side, gloveMat, stripeMat);

    jersey.add(shoulderCap, sleeve, sleeveCuff);
    gloves.add(glove);
    arms.push({ side, shoulderCap, sleeve, sleeveCuff, glove });
  }

  // --- 4. LEGS: BIB LEGS, GRIPPER BANDS, TALL AERO SOCKS & BOA ROAD SHOES ---
  const legs: ApparelLegRefs[] = [];
  const sockCuffMat = apparel?.rainbowBands && !isHolo ? stripeMat : sockMat;

  for (const side of [-1, 1] as const) {
    // Hip socket cap wraps the top end of the bare thigh mesh cleanly across every crank angle
    const bibHipCap = new THREE.Mesh(new THREE.SphereGeometry(0.088, 14, 12), bibMat);
    bibHipCap.name = side === -1 ? 'bibHipCapRight' : 'bibHipCapLeft';
    bibHipCap.scale.set(0.93, 0.88, 1.09);
    bibHipCap.castShadow = castShadow;

    const bibLeg = new THREE.Mesh(buildCyclistThighGeometry(side, 0.0048, -0.03, 0.74, false), bibMat);
    bibLeg.name = side === -1 ? 'bibShortRight' : 'bibShortLeft';
    bibLeg.castShadow = castShadow;

    const bibGripperBand = new THREE.Mesh(
      buildCyclistThighGeometry(side, 0.0056, 0.685, 0.742, false),
      frameAccentMat,
    );
    bibGripperBand.name = side === -1 ? 'bibBandRight' : 'bibBandLeft';

    const sock = new THREE.Mesh(buildCyclistCalfGeometry(side, 0.0038, 0.48, 1.0, false), sockMat);
    sock.name = side === -1 ? 'sockRight' : 'sockLeft';
    sock.castShadow = castShadow;

    const sockCuff = new THREE.Mesh(
      buildCyclistCalfGeometry(side, 0.0044, 0.48, 0.515, false),
      sockCuffMat,
    );
    sockCuff.name = side === -1 ? 'sockCuffRight' : 'sockCuffLeft';

    const shoe = buildProRoadShoe(side, shoeMat, darkPartMat, spokeMat, castShadow);

    shorts.add(bibHipCap, bibLeg, bibGripperBand);
    socks.add(sock, sockCuff);
    shoes.add(shoe);
    legs.push({ side, bibHipCap, bibLeg, bibGripperBand, sock, sockCuff, shoe });
  }

  return {
    groups: {
      root,
      jersey,
      shorts,
      socks,
      shoes,
      gloves,
      helmet: helmetGroup,
      eyewear: eyewearGroup,
    },
    jerseyTorsoPivot,
    shortsPelvisPivot,
    headGearAnchor,
    arms,
    legs,
  };
}
