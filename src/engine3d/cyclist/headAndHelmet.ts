import * as THREE from 'three';
import type { ApparelCatalogItem } from '../../types/ride';
import { buildAeroTubeSegment, buildCyclistNeckGeometry } from './meshPrimitives';
import { UCI_RAINBOW_COLORS, type CyclistMaterials } from './types';

function gauss(x: number, center: number, sigma: number): number {
  const d = (x - center) / sigma;
  return Math.exp(-d * d);
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Generates a smooth, outward-wound sculpted athlete head & face geometry
 * (facing +Z, +Y up) with CGTrader-inspired chiseled jawline, defined nose bridge,
 * philtrum, confident dark eyebrows, almond eyes, and neutral athletic lips.
 */
function buildSculptedHeadGeometry(): THREE.BufferGeometry {
  const latSegs = 46;
  const lonSegs = 52;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= latSegs; i++) {
    const v = i / latSegs; // 0 = crown (+Y), 1 = under-chin (-Y)
    const phi = v * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);

    // Chiseled endurance-cyclist jawline & athletic square chin
    const lowerT = Math.max(0, -cosP);
    const jawNarrow = 1 - lowerT * lowerT * 0.42;

    for (let j = 0; j <= lonSegs; j++) {
      const u = j / lonSegs;
      const s = u * 2 - 1;
      const theta = Math.sign(s) * Math.pow(Math.abs(s), 1.35) * Math.PI;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      let rx = 0.075 * jawNarrow;
      const ry = cosP >= 0 ? 0.096 : 0.085;
      const rz = cosT >= 0 ? 0.085 : 0.096;

      // Subtle temple flattening
      rx -= gauss(cosP, 0.28, 0.26) * Math.pow(Math.abs(sinT), 2.5) * 0.0038;

      let x = rx * sinP * sinT;
      let y = ry * cosP;
      let z = rz * sinP * cosT;

      // Vertex color modulation (multiplied by warm athletic skin hex 0xcf916c)
      let cr = 1.0;
      let cg = 1.0;
      let cb = 1.0;

      if (cosT > 0) {
        const frontMask = Math.pow(cosT, 1.4);
        const absX = Math.abs(sinT * sinP);
        const ax = Math.abs(x);

        // Defined supraorbital brow ridge framing shield eyewear
        z += gauss(y, 0.023, 0.013) * gauss(absX, 0.29, 0.34) * frontMask * 0.0052;

        // Clean orbital socket recess
        z -= gauss(y, 0.009, 0.014) * gauss(absX, 0.36, 0.19) * frontMask * 0.006;

        // Athletic zygomatic cheekbone plane
        const cheek = gauss(y, -0.01, 0.023) * gauss(absX, 0.6, 0.23) * frontMask;
        z += cheek * 0.005;
        x += Math.sign(x || 1) * cheek * 0.004;

        // Straight athletic nose bridge, defined tip & nostril alae
        const noseCenter = gauss(x, 0, 0.0135) * Math.pow(cosT, 4);
        const noseBridge = gauss(y, 0.009, 0.021) * noseCenter * 0.011;
        const noseTip = gauss(y, -0.012, 0.012) * gauss(x, 0, 0.014) * Math.pow(cosT, 5) * 0.02;
        const alae = gauss(y, -0.02, 0.007) * gauss(ax, 0.01, 0.006) * Math.pow(cosT, 4) * 0.0045;
        const subnasal = gauss(y, -0.026, 0.007) * gauss(x, 0, 0.018) * Math.pow(cosT, 4) * 0.005;
        z += noseBridge + noseTip + alae - subnasal;

        // Subtle philtrum dip & neutral determined lips
        const philtrum = gauss(y, -0.03, 0.006) * gauss(x, 0, 0.005) * Math.pow(cosT, 4) * 0.0018;
        const mouthW = gauss(x, 0, 0.027) * Math.pow(cosT, 3.5);
        const upperLip = gauss(y, -0.036, 0.0065) * mouthW * 0.0044;
        const mouthLine = gauss(y, -0.043, 0.006) * mouthW * 0.0042;
        const lowerLip = gauss(y, -0.05, 0.007) * mouthW * 0.0042;
        const mentoCrease = gauss(y, -0.059, 0.007) * mouthW * 0.0036;
        z += upperLip - mouthLine + lowerLip - mentoCrease - philtrum;

        // Strong athletic chin projection
        z += gauss(y, -0.072, 0.018) * gauss(x, 0, 0.029) * Math.pow(cosT, 3) * 0.0105;

        const faceMask = Math.pow(cosT, 2.2);

        // Confident dark eyebrows
        const browMask =
          gauss(y, 0.021 - (ax - 0.024) * 0.1, 0.0042) *
          gauss(ax, 0.026, 0.012) *
          faceMask *
          0.84;
        cr = lerpNum(cr, 0.34, browMask);
        cg = lerpNum(cg, 0.25, browMask);
        cb = lerpNum(cb, 0.21, browMask);

        // Almond eyes / dark iris + lash line visible gently through smoke shield glass
        const eyeWhiteMask =
          gauss(y, 0.009, 0.0038) * gauss(ax, 0.025, 0.0068) * faceMask * 0.65;
        cr = lerpNum(cr, 0.94, eyeWhiteMask);
        cg = lerpNum(cg, 0.9, eyeWhiteMask);
        cb = lerpNum(cb, 0.87, eyeWhiteMask);

        const pupilMask =
          gauss(y, 0.009, 0.0032) * gauss(ax, 0.025, 0.0032) * faceMask * 0.9;
        cr = lerpNum(cr, 0.18, pupilMask);
        cg = lerpNum(cg, 0.16, pupilMask);
        cb = lerpNum(cb, 0.15, pupilMask);

        const lashMask =
          gauss(y, 0.0122, 0.0018) * gauss(ax, 0.025, 0.0074) * faceMask * 0.85;
        cr = lerpNum(cr, 0.22, lashMask);
        cg = lerpNum(cg, 0.17, lashMask);
        cb = lerpNum(cb, 0.16, lashMask);

        // Soft nostril shadow
        const nostrilMask =
          gauss(y, -0.0235, 0.0038) * gauss(ax, 0.0075, 0.0042) * Math.pow(cosT, 3) * 0.55;
        cr = lerpNum(cr, 0.5, nostrilMask);
        cg = lerpNum(cg, 0.36, nostrilMask);
        cb = lerpNum(cb, 0.32, nostrilMask);

        // Subtle muted lips + crisp lip-part line
        const lipMask =
          gauss(y, -0.042, 0.0075) * gauss(ax, 0, 0.0165) * Math.pow(cosT, 3) * 0.72;
        cr = lerpNum(cr, 0.82, lipMask);
        cg = lerpNum(cg, 0.59, lipMask);
        cb = lerpNum(cb, 0.54, lipMask);

        const lipLineMask =
          gauss(y, -0.0425, 0.0022) * gauss(ax, 0, 0.0145) * Math.pow(cosT, 3.5) * 0.78;
        cr = lerpNum(cr, 0.52, lipLineMask);
        cg = lerpNum(cg, 0.35, lipLineMask);
        cb = lerpNum(cb, 0.32, lipLineMask);

        // Faint cheekbones / jawline sculpting shadow
        const jawShadow =
          gauss(y, -0.038, 0.018) * gauss(ax, 0.056, 0.016) * Math.pow(cosT, 1.8) * 0.14;
        cr = lerpNum(cr, 0.84, jawShadow);
        cg = lerpNum(cg, 0.78, jawShadow);
        cb = lerpNum(cb, 0.74, jawShadow);
      }

      // Clean submental underside tucking into neck with soft shadow
      if (y < -0.068 && z < 0.035) {
        y += (0.035 - z) * 0.14;
        const underShadow = Math.min(1, (-0.068 - y) * 35) * 0.28;
        cr = lerpNum(cr, 0.68, underShadow);
        cg = lerpNum(cg, 0.62, underShadow);
        cb = lerpNum(cb, 0.6, underShadow);
      }

      positions.push(x, y, z);
      uvs.push(u, v);
      colors.push(cr, cg, cb);
    }
  }

  const stride = lonSegs + 1;
  for (let i = 0; i < latSegs; i++) {
    for (let j = 0; j < lonSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      // Outward CCW winding: at front equator, (c - a) x (b - a) = (-Y) x (+X) = +Z
      if (i > 0) indices.push(a, c, b);
      if (i < latSegs - 1) indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a neat short dark brown hair cap strictly on the rear/crown hemisphere
 * (`z < 0.018` everywhere so it never covers the front face!) rising cleanly inside
 * the helmet liner (`phiStart = 0.16 * PI`) for a natural bare-head profile.
 */
function buildRearHairGeometry(): THREE.BufferGeometry {
  const latSegs = 14;
  const lonSegs = 22;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const thetaStart = Math.PI * 0.54;
  const thetaEnd = Math.PI * 1.46;
  const phiStart = Math.PI * 0.16;
  const phiEnd = Math.PI * 0.72;

  for (let i = 0; i <= latSegs; i++) {
    const v = i / latSegs;
    const phi = phiStart + (phiEnd - phiStart) * v;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    const lowerT = Math.max(0, -cosP);
    const taper = 1 - lowerT * lowerT * 0.36;

    for (let j = 0; j <= lonSegs; j++) {
      const u = j / lonSegs;
      const theta = thetaStart + (thetaEnd - thetaStart) * u;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta); // strictly negative (behind temples/ears)

      const x = 0.0755 * taper * sinP * sinT;
      const y = (cosP >= 0 ? 0.095 : 0.085) * cosP;
      const z = Math.min(0.016, 0.0965 * sinP * cosT);

      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const stride = lonSegs + 1;
  for (let i = 0; i < latSegs; i++) {
    for (let j = 0; j < lonSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      // Outward CCW winding: at rear (theta=PI), (c - a) x (b - a) = (-Y) x (-X) = -Z
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an open-bottom deeply-vented road cycling helmet shell inspired by
 * CGTrader Slide 10 & 15: 7 physically carved longitudinal airflow channels across
 * the front/crown/sides with darkened recessed troughs and raised structural ribs.
 */
function buildAeroHelmetShellGeometry(inflate: number = 0, carveVents: boolean = true): THREE.BufferGeometry {
  const latSegs = 28;
  const lonSegs = 56;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  // 7 parallel longitudinal vent centerlines across the front/crown/sides
  const ventCentersX = [-0.075, -0.052, -0.027, 0.0, 0.027, 0.052, 0.075];

  for (let i = 0; i <= latSegs; i++) {
    const v = i / latSegs;
    for (let j = 0; j <= lonSegs; j++) {
      const u = j / lonSegs;
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      const frontFactor = Math.max(0, cosT);
      const rearFactor = Math.max(0, -cosT);
      const earArch = Math.pow(Math.abs(sinT), 2.0) * 0.011;
      const rimY =
        0.031 * frontFactor -
        0.016 * rearFactor +
        0.016 * (1 - frontFactor - rearFactor) +
        earArch;

      const phi = v * (Math.PI * 0.54);
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);

      const crownY = 0.114;
      const halfW = 0.099 + inflate;
      const frontZ = 0.105 + inflate;
      const rearZ = 0.146 + inflate;

      let x = halfW * sinP * sinT;
      let y = rimY + (crownY + inflate - rimY) * cosP;
      let z = (cosT >= 0 ? frontZ : rearZ) * sinP * cosT;

      if (cosT < 0) {
        const rearPull = Math.pow(-cosT, 1.5) * Math.sin(phi * 1.15);
        z -= rearPull * 0.018;
        y += rearPull * 0.014;
        if (z < -0.142 - inflate) {
          z = -0.142 - inflate;
        }
      }

      let shadeR = 1.0;
      let shadeG = 1.0;
      let shadeB = 1.0;

      if (carveVents) {
        const phiEnv =
          phi > Math.PI * 0.1 && phi < Math.PI * 0.45
            ? Math.sin(((phi - Math.PI * 0.1) / (Math.PI * 0.35)) * Math.PI)
            : 0;
        const fwdBias = cosT > -0.68 ? Math.min(1, (cosT + 0.68) * 2.2) : 0;
        let ventMask = 0;
        if (phiEnv > 0 && fwdBias > 0) {
          for (const vx of ventCentersX) {
            const d = (x - vx) / 0.0085;
            const slot = Math.exp(-d * d * d * d); // flat-bottom crisp channel profile
            if (slot > ventMask) ventMask = slot;
          }
          ventMask *= phiEnv * fwdBias;
        }

        // Subtle recessed eyebrow intake band right above the front rim
        const browSlot =
          cosT > 0.55 && phi > Math.PI * 0.42 && phi < Math.PI * 0.49
            ? gauss(Math.abs(x), 0.029, 0.013) * Math.pow(cosT, 2)
            : 0;
        const totalVent = Math.min(1, ventMask + browSlot * 0.8);

        if (totalVent > 0.01) {
          const carve = totalVent * 0.0082;
          const rLen = Math.hypot(x, y - 0.03, z) || 1;
          x -= (x / rLen) * carve;
          y -= ((y - 0.03) / rLen) * carve;
          z -= (z / rLen) * carve;
          shadeR = lerpNum(1.0, 0.12, totalVent);
          shadeG = lerpNum(1.0, 0.14, totalVent);
          shadeB = lerpNum(1.0, 0.17, totalVent);
        }
      }

      positions.push(x, y, z);
      uvs.push(u, v);
      colors.push(shadeR, shadeG, shadeB);
    }
  }

  const stride = lonSegs + 1;
  for (let i = 0; i < latSegs; i++) {
    for (let j = 0; j < lonSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      // Outward CCW winding: at front, (c - a) x (b - a) = (-Y) x (+X) = +Z
      if (i > 0) indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an oversized sporty shield cycling lens with inverted-V nose cutout
 * matching CGTrader Slide 10.
 */
function buildShieldLensGeometry(): THREE.BufferGeometry {
  const cols = 30;
  const rows = 8;
  const maxTheta = 1.0;
  const radius = 0.095;
  const centerZ = 0.004;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const theta = (u * 2 - 1) * maxTheta;
      const absN = Math.abs(u * 2 - 1);

      const topY = 0.029 - absN * absN * 0.005;
      const noseArch = gauss(absN, 0, 0.2) * 0.024;
      const cheekSweep = Math.pow(absN, 2.2) * 0.011;
      const botY = -0.016 + noseArch + cheekSweep;

      const y = topY + (botY - topY) * v;
      const toricBulge = Math.sin(v * Math.PI) * 0.0026;
      const localR = radius + toricBulge;

      const x = Math.sin(theta) * localR * 0.91;
      const z = centerZ + Math.cos(theta) * localR;

      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c;
      const b = a + 1;
      const d0 = a + stride;
      const d1 = d0 + 1;
      // Outward CCW winding: (d0 - a) x (b - a) = (-Y) x (+X) = +Z
      indices.push(a, d0, b, b, d0, d1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export interface SeparatedHeadGear {
  headAnchor: THREE.Group;
  headBodyGroup: THREE.Group;
  neckMesh: THREE.Mesh;
  neckBaseJoint: THREE.Mesh;
  helmetGroup: THREE.Group;
  eyewearGroup: THREE.Group;
}

/**
 * Builds the cyclist's bare head/neck/hair body group cleanly separated from the
 * deeply-vented matte road helmet (7 carved Venturi channels, rear exhausts,
 * Y-straps with ear/chin buckles) and two-tone shield sunglasses (white nose bridge
 * & corner temple lugs, thin dark lower rim, semi-transparent smoke lens).
 */
export function buildSeparatedHeadGear(
  role: 'player' | 'ghost' | 'ambient',
  materials: CyclistMaterials,
  apparel?: ApparelCatalogItem,
): SeparatedHeadGear {
  const {
    isHolo,
    isRobo,
    castShadow,
    skinMat,
    headSkinMat,
    helmetMat,
    frameAccentMat,
    visorMat,
    darkPartMat,
  } = materials;

  const headAnchor = new THREE.Group();
  headAnchor.name = 'headAnchor';
  headAnchor.position.set(0, 0.312, 0.52);

  // 1. BARE HEAD BODY (neck, sculpted face with vertex colors, ears, short rear/crown hair)
  const headBodyGroup = new THREE.Group();
  headBodyGroup.name = 'bodyHead';
  headAnchor.add(headBodyGroup);

  const neck = new THREE.Mesh(buildCyclistNeckGeometry(), headSkinMat);
  neck.name = 'bodyNeck';
  neck.castShadow = castShadow;

  const neckBaseJoint = new THREE.Mesh(new THREE.SphereGeometry(0.044, 14, 12), skinMat);
  neckBaseJoint.name = 'bodyNeckBase';
  neckBaseJoint.scale.set(1.06, 0.92, 1.0);
  neckBaseJoint.castShadow = castShadow;

  const headMesh = new THREE.Mesh(buildSculptedHeadGeometry(), headSkinMat);
  headMesh.name = 'riderHead';
  headMesh.castShadow = castShadow;
  headBodyGroup.add(headMesh);

  for (const s of [-1, 1]) {
    const earOuter = new THREE.Mesh(
      new THREE.TorusGeometry(0.014, 0.005, 8, 12, Math.PI * 1.25),
      skinMat,
    );
    earOuter.position.set(s * 0.072, -0.005, -0.008);
    earOuter.rotation.y = s * Math.PI * 0.42;
    earOuter.rotation.z = s * 0.1;
    headBodyGroup.add(earOuter);

    const earLobe = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 8, 8), skinMat);
    earLobe.scale.set(0.65, 1.12, 0.85);
    earLobe.position.set(s * 0.071, -0.015, -0.007);
    headBodyGroup.add(earLobe);
  }

  // Strictly rear/crown dark brown hair cap (every vertex satisfies z < 0.018)
  if (!isHolo && !isRobo) {
    const hairMat = new THREE.MeshStandardMaterial({
      color: 0x241a14,
      roughness: 0.86,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const hairMesh = new THREE.Mesh(buildRearHairGeometry(), hairMat);
    hairMesh.name = 'riderHair';
    headBodyGroup.add(hairMesh);
  }

  // 2. WEARABLE DEEPLY-VENTED ROAD HELMET
  const epsMat = isHolo
    ? darkPartMat
    : new THREE.MeshStandardMaterial({
        color: 0x0b0f17,
        roughness: 0.92,
        metalness: 0.08,
        side: THREE.DoubleSide,
      });

  const isLightHelmet = Boolean(apparel?.helmetHex && apparel.helmetHex > 0x909090);
  const strapMat = isHolo
    ? darkPartMat
    : new THREE.MeshStandardMaterial({
        color: isLightHelmet ? 0xf1f5f9 : 0x161920,
        roughness: 0.72,
        metalness: 0.05,
      });

  // Dedicated vertex-colored helmet shell material so carved vent channels darken crisply
  let shellMat: THREE.Material = helmetMat;
  if (!isHolo && !isRobo && helmetMat instanceof THREE.MeshStandardMaterial) {
    const cloned = helmetMat.clone();
    cloned.vertexColors = true;
    shellMat = cloned;
  }

  const helmetGroup = new THREE.Group();
  helmetGroup.name = 'apparelHelmet';
  helmetGroup.position.set(0, 0.003, -0.003);
  helmetGroup.rotation.x = -0.05;
  headAnchor.add(helmetGroup);

  const outerShell = new THREE.Mesh(buildAeroHelmetShellGeometry(0, true), shellMat);
  outerShell.name = 'helmetOuterShell';
  outerShell.castShadow = castShadow;
  helmetGroup.add(outerShell);

  // Inset EPS foam liner cleanly inside shell (never pokes through skin or outer shell)
  const epsLiner = new THREE.Mesh(buildAeroHelmetShellGeometry(-0.0095, false), epsMat);
  epsLiner.name = 'helmetEpsLiner';
  helmetGroup.add(epsLiner);

  // Optional subtle center stripe on World Champion light helmets only
  if (apparel?.rainbowBands) {
    const stripeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.044, 0.102),
      new THREE.Vector3(0, 0.102, 0.05),
      new THREE.Vector3(0, 0.116, -0.025),
      new THREE.Vector3(0, 0.101, -0.1),
      new THREE.Vector3(0, 0.06, -0.141),
    ]);
    const stripeGeo = new THREE.TubeGeometry(stripeCurve, 22, 0.0075, 8, false);
    stripeGeo.scale(1.0, 0.34, 1);
    helmetGroup.add(new THREE.Mesh(stripeGeo, frameAccentMat));
  }

  // 3 vertical rear Kamm-tail exhaust channels
  for (const ox of [-0.038, 0, 0.038]) {
    const exhaust = new THREE.Mesh(new THREE.BoxGeometry(0.017, 0.038, 0.012), epsMat);
    exhaust.position.set(ox, 0.028, -0.141);
    exhaust.rotation.x = 0.22;
    helmetGroup.add(exhaust);
  }

  // Optional UCI 5-band rainbow rear helmet detail
  if (apparel?.rainbowBands && !isHolo) {
    UCI_RAINBOW_COLORS.forEach((hex, idx) => {
      const band = new THREE.Mesh(
        new THREE.BoxGeometry(0.011, 0.009, 0.006),
        new THREE.MeshStandardMaterial({ color: hex, roughness: 0.28, metalness: 0.1 }),
      );
      band.position.set((idx - 2) * 0.012, 0.058, -0.142);
      band.rotation.x = 0.18;
      helmetGroup.add(band);
    });
  }

  // Rear occipital retention cradle & micro-adjust dial
  for (const s of [-1, 1]) {
    helmetGroup.add(
      buildAeroTubeSegment(
        new THREE.Vector3(s * 0.07, -0.004, -0.052),
        new THREE.Vector3(s * 0.022, -0.026, -0.106),
        0.002,
        0.007,
        0.006,
        darkPartMat,
        false,
        8,
      ),
    );
  }
  const dialGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.01, 12);
  dialGeo.rotateX(Math.PI / 2);
  const dial = new THREE.Mesh(dialGeo, darkPartMat);
  dial.position.set(0, -0.026, -0.11);
  helmetGroup.add(dial);

  // Flat webbing Y-split chinstraps with ear-level Y-buckles & under-chin buckle
  for (const s of [-1, 1]) {
    const frontAnchor = new THREE.Vector3(s * 0.074, 0.018, 0.021);
    const rearAnchor = new THREE.Vector3(s * 0.072, 0.006, -0.029);
    const splitter = new THREE.Vector3(s * 0.068, -0.032, -0.004);
    const underChin = new THREE.Vector3(s * 0.012, -0.082, 0.027);

    helmetGroup.add(
      buildAeroTubeSegment(frontAnchor, splitter, 0.001, 0.0068, 0.0068, strapMat, false, 6),
      buildAeroTubeSegment(rearAnchor, splitter, 0.001, 0.0068, 0.0068, strapMat, false, 6),
      buildAeroTubeSegment(splitter, underChin, 0.001, 0.0072, 0.0072, strapMat, false, 6),
    );

    const earBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.012, 0.011), darkPartMat);
    earBuckle.position.copy(splitter);
    helmetGroup.add(earBuckle);
  }
  const chinBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.008, 0.013), darkPartMat);
  chinBuckle.position.set(0, -0.082, 0.027);
  helmetGroup.add(chinBuckle);

  // 3. TWO-TONE SPORT SHIELD SUNGLASSES (CGTrader Slide 10 style)
  const eyewearGroup = new THREE.Group();
  eyewearGroup.name = 'apparelEyewear';
  headAnchor.add(eyewearGroup);

  const whiteFrameMat = isHolo
    ? darkPartMat
    : new THREE.MeshStandardMaterial({
        color: 0xf1f5f9,
        roughness: 0.28,
        metalness: 0.14,
      });

  const rimDarkMat = isHolo
    ? darkPartMat
    : new THREE.MeshStandardMaterial({
        color: role === 'player' ? 0x111827 : 0x1e293b,
        roughness: 0.36,
        metalness: 0.2,
      });

  const lensMesh = new THREE.Mesh(buildShieldLensGeometry(), visorMat);
  lensMesh.name = 'riderSunglasses';
  eyewearGroup.add(lensMesh);

  // Upper brow bar (crisp white outer corner lugs + dark center bar)
  const browPts: THREE.Vector3[] = [];
  const lowerRimPts: THREE.Vector3[] = [];
  const nosePts: THREE.Vector3[] = [];
  for (let i = 0; i <= 20; i++) {
    const u = i / 20;
    const theta = (u * 2 - 1) * 1.0;
    const absN = Math.abs(u * 2 - 1);
    const r = 0.0965;
    browPts.push(
      new THREE.Vector3(
        Math.sin(theta) * r * 0.91,
        0.0295 - absN * absN * 0.005,
        0.004 + Math.cos(theta) * r,
      ),
    );
    const noseArch = gauss(absN, 0, 0.2) * 0.024;
    const cheekSweep = Math.pow(absN, 2.2) * 0.011;
    lowerRimPts.push(
      new THREE.Vector3(
        Math.sin(theta) * r * 0.91,
        -0.016 + noseArch + cheekSweep,
        0.004 + Math.cos(theta) * r,
      ),
    );
    if (absN <= 0.25) {
      nosePts.push(
        new THREE.Vector3(
          Math.sin(theta) * (r + 0.0018) * 0.91,
          -0.016 + noseArch + cheekSweep,
          0.004 + Math.cos(theta) * (r + 0.0018),
        ),
      );
    }
  }
  eyewearGroup.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(browPts), 22, 0.004, 8, false),
      whiteFrameMat,
    ),
    new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lowerRimPts), 22, 0.0028, 6, false),
      rimDarkMat,
    ),
  );
  // Crisp white inverted-V nose bridge frame (Slide 10 signature)
  if (nosePts.length >= 2) {
    eyewearGroup.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(nosePts), 14, 0.0036, 8, false),
        whiteFrameMat,
      ),
    );
  }

  // Hidden dark nosepiece behind bridge
  const nosePad = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.01, 0.008), darkPartMat);
  nosePad.position.set(0, 0.011, 0.086);
  eyewearGroup.add(nosePad);

  // White upper-corner temple lugs transitioning to matte-black temple arms over ears
  for (const s of [-1, 1]) {
    const lugCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.075, 0.025, 0.056),
      new THREE.Vector3(s * 0.081, 0.022, 0.036),
    ]);
    eyewearGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(lugCurve, 6, 0.0052, 6, false), whiteFrameMat),
    );

    const templeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.081, 0.022, 0.036),
      new THREE.Vector3(s * 0.082, 0.017, 0.008),
      new THREE.Vector3(s * 0.078, 0.008, -0.028),
    ]);
    eyewearGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(templeCurve, 10, 0.0036, 6, false), rimDarkMat),
    );
  }

  return { headAnchor, headBodyGroup, neckMesh: neck, neckBaseJoint, helmetGroup, eyewearGroup };
}

/** Convenience wrapper returning the unified `headAnchor` group. */
export function buildProHeadAndHelmet(
  role: 'player' | 'ghost' | 'ambient',
  materials: CyclistMaterials,
  apparel?: ApparelCatalogItem,
): THREE.Group {
  return buildSeparatedHeadGear(role, materials, apparel).headAnchor;
}
