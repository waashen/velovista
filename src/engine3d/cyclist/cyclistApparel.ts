import * as THREE from 'three';
import type { ApparelCatalogItem } from '../../types/ride';
import {
  SPINE_THORACIC_REST,
  attachSpineSkinningAttributes,
  buildCurvedTorsoGeometry,
  buildCyclistCalfGeometry,
  buildCyclistClavicleGeometry,
  buildCyclistDeltoidCapGeometry,
  buildCyclistPelvisGeometry,
  buildCyclistScapulaGeometry,
  buildCyclistThighGeometry,
  buildCyclistUpperArmGeometry,
  buildRoadShoeShellGeometry,
  createSpineRig,
  type SpineRig,
  type SurfaceColorSampler,
} from './meshPrimitives';
import { UCI_RAINBOW_COLORS, type CyclistApparelGroups, type CyclistMaterials } from './types';

let cachedDossardTex: THREE.Texture | null = null;

function toLinearRGB(hex: number): [number, number, number] {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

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

      ctx.fillStyle = '#0f172a';
      ctx.fillRect(4, 4, 120, 18);
      ctx.fillStyle = '#facc15';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('VELOVISTA', 64, 13);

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
  clavicle: THREE.Mesh;
  scapula: THREE.Mesh;
  shoulderCap: THREE.Mesh;
  sleeve: THREE.Mesh;
  glove: THREE.Group;
}

export interface ApparelLegRefs {
  side: -1 | 1;
  bibHipCap: THREE.Mesh;
  bibLeg: THREE.Mesh;
  bibGripperBand: THREE.Mesh;
  sock: THREE.Mesh;
  sockAnkle: THREE.Mesh;
  sockFootBridge: THREE.Mesh;
  shoe: THREE.Group;
}

export interface CyclistApparelRefs {
  groups: CyclistApparelGroups;
  jerseyTorsoPivot: THREE.Group;
  jerseyShell: THREE.SkinnedMesh;
  jerseyCollar: THREE.Mesh;
  jerseySpineRig: SpineRig;
  shortsSpineRig: SpineRig;
  shortsPelvisPivot: THREE.Group;
  headGearAnchor: THREE.Group;
  arms: ApparelArmRefs[];
  legs: ApparelLegRefs[];
}

/**
 * Builds a sleek 270 mm sculpted matte-white pro road cycling shoe pivoted on
 * the ball-of-foot SPD-SL cleat axis `(0, 0, 0)` with ankle collar at `(0, 0.052, -0.136)`,
 * contoured carbon outsole, heel counter tab, dark ankle liner, steep ramped tongue
 * with crossing BOA lace wires, and dual flush black BOA Li2 dials.
 */
function buildProRoadShoe(
  side: -1 | 1,
  shoeMat: THREE.Material,
  darkPartMat: THREE.Material,
  castShadow: boolean,
): THREE.Group {
  const shoe = new THREE.Group();
  shoe.name = side === -1 ? 'shoeRight' : 'shoeLeft';

  // Single sculpted parametric road shoe upper wrapping sleek 228mm bare foot (+3.5mm clearance)
  const shoeUpper = new THREE.Mesh(buildRoadShoeShellGeometry(side), shoeMat);
  shoeUpper.name = side === -1 ? 'shoeShellR' : 'shoeShellL';
  shoeUpper.castShadow = castShadow;
  shoe.add(shoeUpper);

  // Stiff low-profile carbon outsole + 3-bolt cleat plate centered on spindle (0, 0, 0) + rear heel pad
  const soleMain = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.006, 0.214), darkPartMat);
  soleMain.position.set(-side * 0.001, 0.001, -0.044);
  shoe.add(soleMain);

  const cleat = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.007, 0.05), darkPartMat);
  cleat.position.set(0, -0.004, 0);
  shoe.add(cleat);

  const heelPad = new THREE.Mesh(new THREE.BoxGeometry(0.031, 0.006, 0.022), darkPartMat);
  heelPad.position.set(0, 0.003, -0.146);
  shoe.add(heelPad);

  // Dark padded ankle collar liner framing the white sock entry cleanly
  const collarLiner = new THREE.Mesh(
    new THREE.CylinderGeometry(0.029, 0.0275, 0.014, 16),
    darkPartMat,
  );
  collarLiner.scale.set(0.9, 1, 1.12);
  collarLiner.position.set(0, 0.045, -0.106);
  shoe.add(collarLiner);

  // Black rear Achilles heel counter cup / tab
  const heelTab = new THREE.Mesh(new THREE.BoxGeometry(0.031, 0.03, 0.012), darkPartMat);
  heelTab.position.set(0, 0.03, -0.159);
  heelTab.rotation.x = 0.16;
  shoe.add(heelTab);

  // Steeply ramped upper tongue & 4 crossing dark BOA lace wires
  const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.007, 0.06), darkPartMat);
  tongue.position.set(0, 0.043, -0.048);
  tongue.rotation.x = 0.44;
  shoe.add(tongue);

  for (let i = 0; i < 4; i++) {
    const lz = -0.07 + i * 0.015;
    const ly = 0.055 - i * 0.007;
    const wire = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.0024, 0.0028), darkPartMat);
    wire.position.set(0, ly, lz);
    wire.rotation.set(0.42, i % 2 === 0 ? 0.34 : -0.34, 0);
    shoe.add(wire);
  }

  // Dual outer-instep matte black BOA Li2 dials tilted flush to the shoe upper
  const dialGeo = new THREE.CylinderGeometry(0.0082, 0.0082, 0.0075, 12);
  dialGeo.rotateZ(Math.PI / 2);
  for (const [dy, dz, rx] of [
    [0.043, -0.064, 0.38],
    [0.033, -0.032, 0.32],
  ]) {
    const dial = new THREE.Mesh(dialGeo, darkPartMat);
    dial.position.set(side * 0.028, dy, dz);
    dial.rotation.set(rx, 0, side * -0.18);
    shoe.add(dial);
  }

  return shoe;
}

/**
 * Builds CGTrader Slide 17 pebbled charcoal-black fingerless cycling gloves:
 * dorsal leather shell wrapping the bare palm, stitched knuckle reinforcement pad,
 * Velcro wrist closure tab, and 4 short finger cuffs + thumb cuff leaving all
 * bare tanned distal fingers and thumb tip clearly exposed.
 */
function buildFingerlessGlove(
  side: -1 | 1,
  leatherMat: THREE.Material,
  padMat: THREE.Material,
): THREE.Group {
  const glove = new THREE.Group();
  glove.name = side === -1 ? 'gloveRight' : 'gloveLeft';

  // Contoured dorsal leather shell wrapping metacarpal palm (+2 mm over bare hand)
  const shell = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.019, 0.047), leatherMat);
  shell.name = side === -1 ? 'gloveShellR' : 'gloveShellL';
  shell.position.set(0, 0.0025, 0.003);
  glove.add(shell);

  // Stitched backhand reinforcement pad
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.0045, 0.026), padMat);
  pad.position.set(0, 0.0125, 0.006);
  glove.add(pad);

  // Raised Velcro wrist closure strap tab across wrist top
  const wristStrap = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.0065, 0.016), padMat);
  wristStrap.name = side === -1 ? 'gloveStrapR' : 'gloveStrapL';
  wristStrap.position.set(0, 0.011, -0.016);
  glove.add(wristStrap);

  const cuffCollar = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.02, 0.015), leatherMat);
  cuffCollar.position.set(0, 0.002, -0.018);
  glove.add(cuffCollar);

  // 4 distinct short finger-stall cuffs wrapping only the proximal finger base
  const fingerT = [-0.78, -0.26, 0.26, 0.78];
  const fingerR = [0.0069, 0.0072, 0.0068, 0.006];
  for (let i = 0; i < 4; i++) {
    const fx = -side * (-fingerT[i]) * 0.0185;
    const stall = new THREE.Mesh(
      new THREE.CylinderGeometry(fingerR[i], fingerR[i] * 0.96, 0.015, 8),
      leatherMat,
    );
    stall.rotation.x = Math.PI / 2 + 0.14;
    stall.position.set(fx, 0.001, 0.031);
    glove.add(stall);
  }

  // Short thumb-stall cuff leaving bare thumb tip exposed
  const thumbCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.0076, 0.015, 8), leatherMat);
  thumbCuff.rotation.set(Math.PI / 2 - 0.12, 0, side * 0.72);
  thumbCuff.position.set(-side * 0.027, -0.001, 0.009);
  glove.add(thumbCuff);

  return glove;
}

/**
 * Builds the cyclist's standalone wearable apparel hierarchy (`cyclistApparel`)
 * organized into independently toggleable/swappable sub-groups:
 * `jersey`, `shorts`, `socks`, `shoes`, `gloves`, `helmet`, and `eyewear`.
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
    jerseyVertexMat,
    bibMat,
    bibVertexMat,
    sockVertexMat,
    sockMat,
    shoeMat,
    darkPartMat,
  } = materials;

  const isRainbow = Boolean(apparel?.rainbowBands && !isHolo);
  const baseJerseyHex = apparel?.jerseyHex ?? (role === 'player' ? 0x1b3764 : 0x0284c7);
  const accentHex = apparel?.stripeHex ?? 0xe8772e;
  const gussetHex = apparel?.gussetHex ?? 0xeef2f6;
  const baseBibHex = apparel?.bibHex ?? 0x183159;
  const baseSockHex = apparel?.sockHex ?? 0xf8fafc;

  const cBase = toLinearRGB(baseJerseyHex);
  const cAccent = toLinearRGB(accentHex);
  const cGusset = toLinearRGB(gussetHex);
  const cBib = toLinearRGB(baseBibHex);
  const cSock = toLinearRGB(baseSockHex);
  const cRainbow = UCI_RAINBOW_COLORS.map((hex) => toLinearRGB(hex));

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

  const headGearAnchor = new THREE.Group();
  headGearAnchor.name = 'apparelHeadGearAnchor';
  headGearAnchor.add(helmetGroup, eyewearGroup);

  root.add(jersey, shorts, socks, shoes, gloves, headGearAnchor);

  // --- 1. RAGLAN / RAINBOW ZIP-FRONT JERSEY ---
  const jerseyTorsoPivot = new THREE.Group();
  jerseyTorsoPivot.name = 'jerseyTorsoPivot';
  jersey.add(jerseyTorsoPivot);

  const jerseyColorSampler: SurfaceColorSampler = (u, theta) => {
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const absX = Math.abs(cosT);

    // Subtle fabric crease shading on waist for woven realism
    const waistCrease =
      sinT < 0 && u >= 0.1 && u <= 0.36
        ? 1 + Math.sin(u * Math.PI * 24) * 0.055 * -sinT
        : 1;

    if (isRainbow) {
      if (u >= 0.44 && u <= 0.69) {
        const bandIdx = Math.min(4, Math.floor(((u - 0.44) / 0.25) * 5));
        const b = cRainbow[bandIdx];
        return [b[0] * waistCrease, b[1] * waistCrease, b[2] * waistCrease];
      }
      return [cBase[0] * waistCrease, cBase[1] * waistCrease, cBase[2] * waistCrease];
    }

    // CGTrader Raglan color-blocking: sleek navy core, orange shoulders + slim side flanks, white armpit gussets
    let col = cBase;
    if (u > 0.68 && absX > 0.5) {
      col = cAccent;
    } else if (u > 0.6 && u <= 0.86 && absX > 0.56 && sinT < 0.35) {
      col = cGusset;
    } else if (u >= 0.14 && u <= 0.6 && absX > 0.9) {
      col = cAccent;
    } else if (u >= 0.14 && u <= 0.6 && absX > 0.85 && absX <= 0.9 && sinT < 0.18) {
      col = cGusset;
    }

    return [col[0] * waistCrease, col[1] * waistCrease, col[2] * waistCrease];
  };

  const jerseySpineRig = createSpineRig('jersey');
  jerseyTorsoPivot.add(jerseySpineRig.pelvisBone);

  const jerseyShell = new THREE.SkinnedMesh(
    buildCurvedTorsoGeometry({
      sliceStart: 0.12,
      sliceEnd: 0.985,
      radialInflate: 0.0055,
      closeEnds: false,
      includePockets: true,
      colorSample: isHolo ? () => [1, 1, 1] : jerseyColorSampler,
    }),
    jerseyVertexMat,
  );
  jerseyShell.name = 'jerseyShell';
  jerseyShell.castShadow = castShadow;
  jerseyShell.frustumCulled = false;
  jerseyTorsoPivot.add(jerseyShell);
  jerseyShell.bind(jerseySpineRig.skeleton);

  // Full-length dark front zipper track + metallic silver pull tab at collar throat
  if (!isHolo) {
    const zipMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.45,
      metalness: 0.35,
    });
    const zipPullMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.22,
      metalness: 0.88,
    });
    const zipPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 14; i++) {
      const u = 0.125 + (i / 14) * 0.815;
      const cy = 0.245 * u + Math.sin(u * Math.PI) * 0.044;
      const cz = 0.475 * u - Math.sin(u * Math.PI) * 0.012;
      const uPrev = Math.max(0, u - 0.02);
      const uNext = Math.min(1, u + 0.02);
      const ty = 0.245 * (uNext - uPrev) + (Math.sin(uNext * Math.PI) - Math.sin(uPrev * Math.PI)) * 0.044;
      const tz = 0.475 * (uNext - uPrev) - (Math.sin(uNext * Math.PI) - Math.sin(uPrev * Math.PI)) * 0.012;
      const tLen = Math.hypot(ty, tz) || 1;
      const dy = tz / tLen;
      const dz = -ty / tLen;
      const baseDepth =
        u < 0.78
          ? 0.088 + Math.sin(Math.min(1, u / 0.78) * Math.PI * 0.78) * 0.032
          : 0.106 - ((u - 0.78) / 0.22) * 0.056;
      const rV = baseDepth * 0.92 + 0.0058;
      zipPts.push(new THREE.Vector3(0, cy - dy * rV, cz - dz * rV));
    }
    const zipGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(zipPts), 16, 0.0028, 6, false);
    attachSpineSkinningAttributes(zipGeo, (_x, _y, z) => Math.max(0, Math.min(1, z / 0.475)));
    const frontZipper = new THREE.SkinnedMesh(zipGeo, zipMat);
    frontZipper.name = 'frontZipper';
    frontZipper.frustumCulled = false;
    jerseyTorsoPivot.add(frontZipper);
    frontZipper.bind(jerseySpineRig.skeleton);

    const pullPos = zipPts[zipPts.length - 1];
    const zipPull = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.011, 0.004), zipPullMat);
    zipPull.position.set(
      pullPos.x - SPINE_THORACIC_REST.x,
      pullPos.y - 0.003 - SPINE_THORACIC_REST.y,
      pullPos.z + 0.002 - SPINE_THORACIC_REST.z,
    );
    jerseySpineRig.thoracicBone.add(zipPull);
  }

  // Closed upper-chest yoke bridge parented to thoracicBone so it seals with dorsal C7/T1 collar
  const collarYoke = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), jerseyMat);
  collarYoke.name = 'jerseyCollarYoke';
  collarYoke.scale.set(1.06, 0.9, 0.96);
  collarYoke.position.set(
    0 - SPINE_THORACIC_REST.x,
    0.258 - SPINE_THORACIC_REST.y,
    0.446 - SPINE_THORACIC_REST.z,
  );
  collarYoke.castShadow = castShadow;
  jerseySpineRig.thoracicBone.add(collarYoke);

  // Dynamic neck-coupled collar mounted directly in rider/body space so it stays
  // concentric around the articulating cervical neck across every posture
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.048, 0.054, 1, 18, 1, false),
    jerseyMat,
  );
  collar.name = 'jerseyCollar';
  collar.castShadow = castShadow;
  jersey.add(collar);

  // Lower-back #1 Tour de France race number dossard (World Champion race kit only)
  if (role === 'player' && isRainbow) {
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
    const thSpan = 0.42;

    const pPrev = new THREE.Vector3();
    const pNext = new THREE.Vector3();
    const tang = new THREE.Vector3();
    const dors = new THREE.Vector3();
    const sideV = new THREE.Vector3(1, 0, 0);
    const sp = (u: number) =>
      new THREE.Vector3(0, 0.245 * u + Math.sin(u * Math.PI) * 0.044, 0.475 * u - Math.sin(u * Math.PI) * 0.012);

    for (let r = 0; r <= dRows; r++) {
      const v = r / dRows;
      const u = uMin + (uMax - uMin) * v;
      const center = sp(u);
      pPrev.copy(sp(Math.max(0, u - 0.02)));
      pNext.copy(sp(Math.min(1, u + 0.02)));
      tang.subVectors(pNext, pPrev).normalize();
      dors.crossVectors(tang, sideV).normalize();

      const halfX =
        u < 0.22
          ? 0.124 - (u / 0.22) * 0.01
          : 0.114 + Math.sin(Math.min(1, (u - 0.22) / 0.6 / 0.9) * Math.PI * 0.54) * 0.054;
      const pocketSwell = Math.exp(-Math.pow((u - 0.25) / 0.095, 2)) * 0.014;
      const baseDepth = 0.088 + Math.sin(Math.min(1, u / 0.78) * Math.PI * 0.78) * 0.032;
      const yR = baseDepth * 0.96 + pocketSwell + 0.011;
      const xR = halfX + 0.011;

      for (let c = 0; c <= dCols; c++) {
        const uu = c / dCols;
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
        dIdx.push(a, b, d0, b, d1, d0);
      }
    }
    dossardGeo.setAttribute('position', new THREE.Float32BufferAttribute(dPos, 3));
    dossardGeo.setAttribute('uv', new THREE.Float32BufferAttribute(dUv, 2));
    dossardGeo.setIndex(dIdx);
    dossardGeo.computeVertexNormals();

    attachSpineSkinningAttributes(dossardGeo, (_x, _y, z) => Math.max(0, Math.min(1, z / 0.475)));
    const dossard = new THREE.SkinnedMesh(dossardGeo, dossardMat);
    dossard.name = 'raceDossard';
    dossard.frustumCulled = false;
    jerseyTorsoPivot.add(dossard);
    dossard.bind(jerseySpineRig.skeleton);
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
    core.position.set(
      0 - SPINE_THORACIC_REST.x,
      0.272 - SPINE_THORACIC_REST.y,
      0.292 - SPINE_THORACIC_REST.z,
    );
    jerseySpineRig.thoracicBone.add(core);
  }

  // --- 2. BIB SHORTS WITH OUTER-THIGH CHEVRON STRIPES ---
  const shortsPelvisPivot = new THREE.Group();
  shortsPelvisPivot.name = 'shortsPelvisPivot';
  shorts.add(shortsPelvisPivot);

  const shortsSpineRig = createSpineRig('shorts');
  shortsPelvisPivot.add(shortsSpineRig.pelvisBone);

  const bibWaistShell = new THREE.SkinnedMesh(
    buildCurvedTorsoGeometry({
      sliceStart: 0.0,
      sliceEnd: 0.18,
      radialInflate: 0.0042,
      closeEnds: false,
      includePockets: false,
      colorSample: () => [1, 1, 1],
    }),
    bibMat,
  );
  bibWaistShell.name = 'bibWaistShell';
  bibWaistShell.castShadow = castShadow;
  bibWaistShell.frustumCulled = false;
  shortsPelvisPivot.add(bibWaistShell);
  bibWaistShell.bind(shortsSpineRig.skeleton);

  const bibPelvisShell = new THREE.Mesh(buildCyclistPelvisGeometry(0.0045), bibMat);
  bibPelvisShell.name = 'bibPelvisShell';
  bibPelvisShell.castShadow = castShadow;
  shortsPelvisPivot.add(bibPelvisShell);

  for (const s of [-1, 1]) {
    const bibGlute = new THREE.Mesh(new THREE.SphereGeometry(0.0585, 14, 12), bibMat);
    bibGlute.name = s === -1 ? 'bibGluteR' : 'bibGluteL';
    bibGlute.scale.set(0.94, 0.72, 0.96);
    bibGlute.position.set(s * 0.06, 0.018, -0.03);
    bibGlute.castShadow = castShadow;
    shortsPelvisPivot.add(bibGlute);
  }

  // --- 3. ARMS: MID-BICEP RAGLAN SLEEVES & PEBBLED FINGERLESS GLOVES ---
  const gloveLeatherMat = isHolo
    ? darkPartMat
    : new THREE.MeshStandardMaterial({
        color: 0x222730,
        roughness: 0.66,
        metalness: 0.08,
      });
  const glovePadMat = isHolo
    ? darkPartMat
    : new THREE.MeshStandardMaterial({
        color: 0x2f3642,
        roughness: 0.58,
        metalness: 0.1,
      });

  const arms: ApparelArmRefs[] = [];
  for (const side of [-1, 1] as const) {
    const clavicleColorSampler: SurfaceColorSampler = (t) => {
      if (isHolo) return [1, 1, 1];
      if (isRainbow) return cBase;
      // Smooth raglan shoulder accent over acromion transitioning softly into jersey base at collar
      return t < 0.42 ? cBase : cAccent;
    };
    const clavicle = new THREE.Mesh(
      buildCyclistClavicleGeometry(side, 0.0046, clavicleColorSampler),
      jerseyVertexMat,
    );
    clavicle.name = side === -1 ? 'jerseyClavicleR' : 'jerseyClavicleL';
    clavicle.castShadow = castShadow;

    const scapulaColorSampler: SurfaceColorSampler = (t) => {
      if (isHolo) return [1, 1, 1];
      if (isRainbow) return cBase;
      return t < 0.48 ? cBase : cAccent;
    };
    const scapula = new THREE.Mesh(
      buildCyclistScapulaGeometry(side, 0.0045, scapulaColorSampler),
      jerseyVertexMat,
    );
    scapula.name = side === -1 ? 'jerseyScapulaR' : 'jerseyScapulaL';
    scapula.castShadow = castShadow;

    const deltoidColorSampler: SurfaceColorSampler = () => {
      if (isHolo) return [1, 1, 1];
      return isRainbow ? cBase : cAccent;
    };
    const shoulderCap = new THREE.Mesh(
      buildCyclistDeltoidCapGeometry(side, 0.0048, deltoidColorSampler),
      jerseyVertexMat,
    );
    shoulderCap.name = side === -1 ? 'jerseyShoulderR' : 'jerseyShoulderL';
    shoulderCap.castShadow = castShadow;

    const sleeveColorSampler: SurfaceColorSampler = (t, theta) => {
      if (isHolo) return [1, 1, 1];
      if (isRainbow) {
        if (t >= 0.58) return cRainbow[0];
        return cBase;
      }
      const sinT = Math.sin(theta); // +Z posterior, -Z anterior
      const inboard = -side * Math.cos(theta);
      // Crisp cuff band at bottom of mid-bicep sleeve
      if (t >= 0.57) return cBase;
      // White raglan gusset tucked cleanly at inner-front armpit; orange over top/outer deltoid dome
      if (t >= 0 && t < 0.48 && sinT < -0.25 && inboard > 0.1) return cGusset;
      return cAccent;
    };

    const sleeve = new THREE.Mesh(
      buildCyclistUpperArmGeometry(0.0048, -0.11, 0.66, { start: true, end: false }, sleeveColorSampler),
      jerseyVertexMat,
    );
    sleeve.name = side === -1 ? 'sleeveRight' : 'sleeveLeft';
    sleeve.castShadow = castShadow;

    const glove = buildFingerlessGlove(side, gloveLeatherMat, glovePadMat);

    jersey.add(clavicle, scapula, shoulderCap, sleeve);
    gloves.add(glove);
    arms.push({ side, clavicle, scapula, shoulderCap, sleeve, glove });
  }

  // --- 4. LEGS: CHEVRON SHORTS, DUAL-STRIPE SOCKS & DUAL-BOA LACED SHOES ---
  const legs: ApparelLegRefs[] = [];
  const stripeAccentHex = apparel?.rainbowBands ? 0xef4444 : accentHex;
  const sockStripeColor = isRainbow ? cRainbow[0] : cBase;

  for (const side of [-1, 1] as const) {
    const bibHipCap = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 12), bibMat);
    bibHipCap.name = side === -1 ? 'bibHipCapRight' : 'bibHipCapLeft';
    bibHipCap.scale.set(0.94, 0.78, 1.02);
    bibHipCap.castShadow = castShadow;

    const bibColorSampler: SurfaceColorSampler = (t, theta) => {
      if (isHolo || isRainbow) return cBib;
      const outboard = side * Math.cos(theta);
      if (outboard < 0.15) return cBib;
      // Diagonal chevron sweeping down toward outer thigh (CGTrader Slide 1 & 2)
      const diag = t + outboard * 0.22;
      if (diag >= 0.5 && diag < 0.555) return cGusset;
      if (diag >= 0.555 && diag < 0.615) return cAccent;
      return cBib;
    };

    const bibLeg = new THREE.Mesh(
      buildCyclistThighGeometry(side, 0.0052, -0.12, 0.69, { start: true, end: false }, bibColorSampler),
      bibVertexMat,
    );
    bibLeg.name = side === -1 ? 'bibShortRight' : 'bibShortLeft';
    bibLeg.castShadow = castShadow;

    const bibGripperBand = new THREE.Mesh(
      buildCyclistThighGeometry(side, 0.0056, 0.648, 0.695, false),
      new THREE.MeshStandardMaterial({
        color: isHolo ? 0x38bdf8 : stripeAccentHex,
        roughness: 0.48,
        metalness: 0.1,
        side: THREE.DoubleSide,
      }),
    );
    bibGripperBand.name = side === -1 ? 'bibBandRight' : 'bibBandLeft';

    // Mid-calf white athletic socks with two crisp horizontal navy stripes (CGTrader Slide 1 & 2)
    const sockColorSampler: SurfaceColorSampler = (t) => {
      if (isHolo) return [1, 1, 1];
      if ((t >= 0.585 && t <= 0.606) || (t >= 0.625 && t <= 0.646)) {
        return sockStripeColor;
      }
      return cSock;
    };

    const sock = new THREE.Mesh(
      buildCyclistCalfGeometry(side, 0.0038, 0.54, 1.0, false, sockColorSampler),
      sockVertexMat,
    );
    sock.name = side === -1 ? 'sockRight' : 'sockLeft';
    sock.castShadow = castShadow;

    // Seamless rounded sock ankle joint & collar bridge plunging cleanly inside shoe collar
    const sockAnkle = new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 12), sockMat);
    sockAnkle.name = side === -1 ? 'sockAnkleRight' : 'sockAnkleLeft';
    sockAnkle.scale.set(0.89, 1.14, 1.08);
    sockAnkle.castShadow = castShadow;

    const sockFootBridge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.028, 0.032, 14),
      sockMat,
    );
    sockFootBridge.name = side === -1 ? 'sockBridgeRight' : 'sockBridgeLeft';
    sockFootBridge.scale.set(0.88, 1, 1.06);

    const shoe = buildProRoadShoe(side, shoeMat, darkPartMat, castShadow);

    shorts.add(bibHipCap, bibLeg, bibGripperBand);
    socks.add(sock, sockAnkle, sockFootBridge);
    shoes.add(shoe);
    legs.push({ side, bibHipCap, bibLeg, bibGripperBand, sock, sockAnkle, sockFootBridge, shoe });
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
    jerseyShell,
    jerseyCollar: collar,
    jerseySpineRig,
    shortsSpineRig,
    shortsPelvisPivot,
    headGearAnchor,
    arms,
    legs,
  };
}
