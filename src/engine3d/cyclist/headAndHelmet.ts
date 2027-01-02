import * as THREE from 'three';
import type { ApparelCatalogItem, RiderGender } from '../../types/ride';
import { buildAeroTubeSegment } from './meshPrimitives';
import { UCI_RAINBOW_COLORS, type CyclistMaterials } from './types';

function gauss(x: number, center: number, sigma: number): number {
  const d = (x - center) / sigma;
  return Math.exp(-d * d);
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export interface SculptedHeadVertexSample {
  x: number;
  y: number;
  z: number;
  cr: number;
  cg: number;
  cb: number;
}

/**
 * Evaluates a single vertex on the sculpted athlete head & face surface
 * (facing +Z, +Y up, +X left) for polar angle `phi ∈ [0, PI]` (0 = crown,
 * PI = under-chin) and azimuth `thetaHead ∈ [-PI, PI]` (0 = front face).
 */
export function sampleSculptedHeadVertex(
  phi: number,
  thetaHead: number,
  gender: RiderGender = 'male',
): SculptedHeadVertexSample {
  const sinP = Math.sin(phi);
  const cosP = Math.cos(phi);
  const sinT = Math.sin(thetaHead);
  const cosT = Math.cos(thetaHead);

  const isFemale = gender === 'female';
  // Chiseled endurance-cyclist jawline; female uses compact 165 cm / 53 kg oval taper
  const lowerT = Math.max(0, -cosP);
  const jawNarrow = 1 - lowerT * lowerT * (isFemale ? 0.54 : 0.42);

  let rx = (isFemale ? 0.0715 : 0.075) * jawNarrow;
  const ry = isFemale ? (cosP >= 0 ? 0.092 : 0.078) : cosP >= 0 ? 0.096 : 0.085;
  const rz = isFemale ? (cosT >= 0 ? 0.08 : 0.091) : cosT >= 0 ? 0.085 : 0.096;

  // Subtle temple flattening
  rx -= gauss(cosP, 0.28, 0.26) * Math.pow(Math.abs(sinT), 2.5) * (isFemale ? 0.003 : 0.0038);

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

    // Supraorbital brow ridge framing shield eyewear (softened for female profile)
    z +=
      gauss(y, isFemale ? 0.022 : 0.023, 0.013) *
      gauss(absX, isFemale ? 0.28 : 0.29, 0.34) *
      frontMask *
      (isFemale ? 0.0022 : 0.0052);

    // Clean orbital socket recess
    z -=
      gauss(y, 0.009, 0.014) *
      gauss(absX, isFemale ? 0.34 : 0.36, 0.19) *
      frontMask *
      (isFemale ? 0.0048 : 0.006);

    // Athletic zygomatic cheekbone plane (higher & more sculpted on female reference)
    const cheek =
      gauss(y, isFemale ? -0.006 : -0.01, isFemale ? 0.02 : 0.023) *
      gauss(absX, isFemale ? 0.56 : 0.6, 0.23) *
      frontMask;
    z += cheek * (isFemale ? 0.0058 : 0.005);
    x += Math.sign(x || 1) * cheek * (isFemale ? 0.0034 : 0.004);

    // Straight athletic nose bridge, defined tip & nostril alae
    const noseCenter = gauss(x, 0, isFemale ? 0.011 : 0.0135) * Math.pow(cosT, 4);
    const noseBridge = gauss(y, 0.009, 0.021) * noseCenter * (isFemale ? 0.0085 : 0.011);
    const noseTip =
      gauss(y, isFemale ? -0.011 : -0.012, isFemale ? 0.011 : 0.012) *
      gauss(x, 0, isFemale ? 0.0115 : 0.014) *
      Math.pow(cosT, 5) *
      (isFemale ? 0.0145 : 0.02);
    const alae =
      gauss(y, isFemale ? -0.0185 : -0.02, 0.007) *
      gauss(ax, isFemale ? 0.0085 : 0.01, 0.006) *
      Math.pow(cosT, 4) *
      (isFemale ? 0.0036 : 0.0045);
    const subnasal =
      gauss(y, isFemale ? -0.0245 : -0.026, 0.007) *
      gauss(x, 0, isFemale ? 0.015 : 0.018) *
      Math.pow(cosT, 4) *
      (isFemale ? 0.004 : 0.005);
    z += noseBridge + noseTip + alae - subnasal;

    // Subtle philtrum dip & neutral determined lips
    const philtrum =
      gauss(y, isFemale ? -0.028 : -0.03, 0.006) * gauss(x, 0, 0.005) * Math.pow(cosT, 4) * 0.0018;
    const mouthW = gauss(x, 0, isFemale ? 0.024 : 0.027) * Math.pow(cosT, 3.5);
    const upperLip = gauss(y, isFemale ? -0.0335 : -0.036, 0.0065) * mouthW * 0.0044;
    const mouthLine = gauss(y, isFemale ? -0.04 : -0.043, 0.006) * mouthW * 0.0042;
    const lowerLip = gauss(y, isFemale ? -0.0465 : -0.05, 0.007) * mouthW * (isFemale ? 0.0038 : 0.0042);
    const mentoCrease =
      gauss(y, isFemale ? -0.055 : -0.059, 0.007) * mouthW * (isFemale ? 0.0028 : 0.0036);
    z += upperLip - mouthLine + lowerLip - mentoCrease - philtrum;

    // Chin projection (neat softly rounded athletic chin on female vs strong square male chin)
    z +=
      gauss(y, isFemale ? -0.065 : -0.072, isFemale ? 0.016 : 0.018) *
      gauss(x, 0, isFemale ? 0.02 : 0.029) *
      Math.pow(cosT, 3) *
      (isFemale ? 0.0065 : 0.0105);

    const faceMask = Math.pow(cosT, 2.2);
    const eyeAx = isFemale ? 0.0235 : 0.025;

    // Eyebrows (arched honey-taupe on female, dark confident on male)
    const browMask = isFemale
      ? gauss(y, 0.0205 + gauss(ax, 0.027, 0.012) * 0.0028 - (ax - 0.024) * 0.06, 0.0032) *
        gauss(ax, 0.024, 0.0115) *
        faceMask *
        0.82
      : gauss(y, 0.021 - (ax - 0.024) * 0.1, 0.0042) *
        gauss(ax, 0.026, 0.012) *
        faceMask *
        0.84;
    cr = lerpNum(cr, isFemale ? 0.48 : 0.34, browMask);
    cg = lerpNum(cg, isFemale ? 0.35 : 0.25, browMask);
    cb = lerpNum(cb, isFemale ? 0.21 : 0.21, browMask);

    // Almond eyes / dark iris + lash line visible gently through smoke shield glass
    const eyeWhiteMask =
      gauss(y, 0.009, 0.0038) * gauss(ax, eyeAx, 0.0068) * faceMask * 0.65;
    cr = lerpNum(cr, 0.94, eyeWhiteMask);
    cg = lerpNum(cg, 0.9, eyeWhiteMask);
    cb = lerpNum(cb, 0.87, eyeWhiteMask);

    const pupilMask =
      gauss(y, 0.009, 0.0032) * gauss(ax, eyeAx, 0.0032) * faceMask * 0.9;
    cr = lerpNum(cr, 0.18, pupilMask);
    cg = lerpNum(cg, 0.16, pupilMask);
    cb = lerpNum(cb, 0.15, pupilMask);

    const lashMask =
      gauss(y, 0.0122, isFemale ? 0.0021 : 0.0018) *
      gauss(ax, eyeAx, isFemale ? 0.0076 : 0.0074) *
      faceMask *
      (isFemale ? 0.92 : 0.85);
    cr = lerpNum(cr, isFemale ? 0.16 : 0.22, lashMask);
    cg = lerpNum(cg, isFemale ? 0.12 : 0.17, lashMask);
    cb = lerpNum(cb, isFemale ? 0.12 : 0.16, lashMask);

    // Soft nostril shadow
    const nostrilMask =
      gauss(y, isFemale ? -0.0215 : -0.0235, 0.0038) *
      gauss(ax, isFemale ? 0.0068 : 0.0075, 0.0042) *
      Math.pow(cosT, 3) *
      0.55;
    cr = lerpNum(cr, 0.5, nostrilMask);
    cg = lerpNum(cg, 0.36, nostrilMask);
    cb = lerpNum(cb, 0.32, nostrilMask);

    // Subtle lips + crisp lip-part line (warm rose-terracotta on female)
    const lipY = isFemale ? -0.0395 : -0.042;
    const lipMask =
      gauss(y, lipY, 0.0075) *
      gauss(ax, 0, isFemale ? 0.015 : 0.0165) *
      Math.pow(cosT, 3) *
      (isFemale ? 0.78 : 0.72);
    cr = lerpNum(cr, isFemale ? 0.8 : 0.82, lipMask);
    cg = lerpNum(cg, isFemale ? 0.46 : 0.59, lipMask);
    cb = lerpNum(cb, isFemale ? 0.44 : 0.54, lipMask);

    const lipLineMask =
      gauss(y, lipY - 0.0005, 0.0022) *
      gauss(ax, 0, isFemale ? 0.0135 : 0.0145) *
      Math.pow(cosT, 3.5) *
      0.78;
    cr = lerpNum(cr, 0.52, lipLineMask);
    cg = lerpNum(cg, 0.35, lipLineMask);
    cb = lerpNum(cb, 0.32, lipLineMask);

    // Faint cheekbones / jawline sculpting shadow
    const jawShadow =
      gauss(y, isFemale ? -0.034 : -0.038, 0.018) *
      gauss(ax, isFemale ? 0.052 : 0.056, 0.016) *
      Math.pow(cosT, 1.8) *
      0.14;
    cr = lerpNum(cr, 0.84, jawShadow);
    cg = lerpNum(cg, 0.78, jawShadow);
    cb = lerpNum(cb, 0.74, jawShadow);
  }

  // Clean submental underside tucking into neck with soft shadow
  const chinFoldY = isFemale ? -0.062 : -0.068;
  if (y < chinFoldY && z < 0.035) {
    y += (0.035 - z) * 0.14;
    const underShadow = Math.min(1, (chinFoldY - y) * 35) * 0.28;
    cr = lerpNum(cr, 0.68, underShadow);
    cg = lerpNum(cg, 0.62, underShadow);
    cb = lerpNum(cb, 0.6, underShadow);
  }

  return { x, y, z, cr, cg, cb };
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
  gender: RiderGender = 'male',
): SeparatedHeadGear {
  const {
    isHolo,
    skinMat,
    helmetMat,
    frameAccentMat,
    visorMat,
    darkPartMat,
  } = materials;

  const headAnchor = new THREE.Group();
  headAnchor.name = 'headAnchor';
  headAnchor.position.set(0, 0.312, 0.52);

  // 1. HEAD ATTACHMENTS (ears & short rear/crown hair — head & neck skin are welded into unified 13-bone bodyTorso)
  const headBodyGroup = new THREE.Group();
  headBodyGroup.name = 'bodyHead';
  headAnchor.add(headBodyGroup);

  for (const s of [-1, 1]) {
    const earX = gender === 'female' ? 0.0685 : 0.072;
    const earOuter = new THREE.Mesh(
      new THREE.TorusGeometry(0.014, 0.005, 8, 12, Math.PI * 1.25),
      skinMat,
    );
    earOuter.position.set(s * earX, -0.005, -0.008);
    earOuter.rotation.y = s * Math.PI * 0.42;
    earOuter.rotation.z = s * 0.1;
    headBodyGroup.add(earOuter);

    const earLobe = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 8, 8), skinMat);
    earLobe.scale.set(0.65, 1.12, 0.85);
    earLobe.position.set(s * (earX - 0.001), -0.015, -0.007);
    headBodyGroup.add(earLobe);
  }

  // Strictly rear/crown hair cap (warm honey-blonde for female reference, dark brown for male)
  if (!isHolo) {
    const hairMat = new THREE.MeshStandardMaterial({
      color: gender === 'female' ? 0xb88946 : 0x241a14,
      roughness: gender === 'female' ? 0.56 : 0.84,
      metalness: gender === 'female' ? 0.04 : 0.02,
      side: THREE.DoubleSide,
    });
    const hairMesh = new THREE.Mesh(buildRearHairGeometry(), hairMat);
    hairMesh.name = 'riderHair';
    headBodyGroup.add(hairMesh);

    if (gender === 'female') {
      // Sculpted athletic ponytail emerging cleanly beneath the rear helmet vent
      const tieMat = new THREE.MeshStandardMaterial({
        color: apparel?.stripeHex ?? 0x0f172a,
        roughness: 0.55,
        metalness: 0.05,
      });
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.006, 8, 16), tieMat);
      tie.position.set(0, -0.028, -0.106);
      tie.rotation.x = 0.35;
      tie.name = 'riderHairTie';
      headBodyGroup.add(tie);

      const ponyCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.028, -0.106),
        new THREE.Vector3(0, -0.068, -0.148),
        new THREE.Vector3(0, -0.128, -0.172),
        new THREE.Vector3(0, -0.192, -0.168),
      ]);
      const ponyGeo = new THREE.TubeGeometry(ponyCurve, 12, 0.024, 10, false);
      const posAttr = ponyGeo.getAttribute('position');
      for (let i = 0; i < posAttr.count; i++) {
        const ringIdx = Math.floor(i / 11);
        const t = Math.min(1, ringIdx / 12);
        const center = ponyCurve.getPoint(t);
        const taper = 0.72 + 0.42 * Math.sin(t * Math.PI) - t * 0.48;
        const dx = posAttr.getX(i) - center.x;
        const dy = posAttr.getY(i) - center.y;
        const dz = posAttr.getZ(i) - center.z;
        posAttr.setXYZ(
          i,
          center.x + dx * taper * 0.92,
          center.y + dy * taper,
          center.z + dz * taper,
        );
      }
      ponyGeo.computeVertexNormals();
      const ponytail = new THREE.Mesh(ponyGeo, hairMat);
      ponytail.name = 'riderPonytail';
      ponytail.castShadow = !isHolo;
      headBodyGroup.add(ponytail);
    }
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
  if (!isHolo && helmetMat instanceof THREE.MeshStandardMaterial) {
    const cloned = helmetMat.clone();
    cloned.vertexColors = true;
    shellMat = cloned;
  }

  const helmetGroup = new THREE.Group();
  helmetGroup.name = 'apparelHelmet';
  helmetGroup.position.set(0, 0.003, -0.003);
  helmetGroup.rotation.x = -0.05;
  if (gender === 'female') {
    helmetGroup.scale.setScalar(0.93);
  }
  headAnchor.add(helmetGroup);

  const outerShell = new THREE.Mesh(buildAeroHelmetShellGeometry(0, true), shellMat);
  outerShell.name = 'helmetOuterShell';
  outerShell.castShadow = !isHolo;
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
  if (gender === 'female') {
    eyewearGroup.scale.setScalar(0.93);
  }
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

  return { headAnchor, headBodyGroup, helmetGroup, eyewearGroup };
}

/** Convenience wrapper returning the unified `headAnchor` group. */
export function buildProHeadAndHelmet(
  role: 'player' | 'ghost' | 'ambient',
  materials: CyclistMaterials,
  apparel?: ApparelCatalogItem,
  gender: RiderGender = 'male',
): THREE.Group {
  return buildSeparatedHeadGear(role, materials, apparel, gender).headAnchor;
}
