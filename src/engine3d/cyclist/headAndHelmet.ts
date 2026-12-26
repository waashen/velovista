import * as THREE from 'three';
import type { ApparelCatalogItem } from '../../types/ride';
import { buildAeroTubeSegment } from './meshPrimitives';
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
 * (facing +Z, +Y up) with subtle facial vertex colors (eyebrows, eyes, lips,
 * nostril & submental shading) so the bare head reads human even with eyewear hidden.
 */
function buildSculptedHeadGeometry(): THREE.BufferGeometry {
  const latSegs = 44;
  const lonSegs = 48;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= latSegs; i++) {
    const v = i / latSegs; // 0 = crown (+Y), 1 = under-chin (-Y)
    const phi = v * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);

    // Taper lower half into a lean endurance-cyclist jawline & athletic chin
    const lowerT = Math.max(0, -cosP);
    const jawNarrow = 1 - lowerT * lowerT * 0.44;

    for (let j = 0; j <= lonSegs; j++) {
      const u = j / lonSegs;
      // Warp [-1, 1] with power 1.35 to cluster extra vertices around theta = 0 (+Z face)
      const s = u * 2 - 1;
      const theta = Math.sign(s) * Math.pow(Math.abs(s), 1.35) * Math.PI;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      let rx = 0.074 * jawNarrow;
      const ry = cosP >= 0 ? 0.095 : 0.084;
      const rz = cosT >= 0 ? 0.084 : 0.095;

      // Subtle temple flattening
      rx -= gauss(cosP, 0.28, 0.26) * Math.pow(Math.abs(sinT), 2.5) * 0.0035;

      let x = rx * sinP * sinT;
      let y = ry * cosP;
      let z = rz * sinP * cosT;

      // Smooth vertex color modulation (multiplied by warm base skin hex 0xd8a084)
      let cr = 1.0;
      let cg = 1.0;
      let cb = 1.0;

      if (cosT > 0) {
        const frontMask = Math.pow(cosT, 1.4);
        const absX = Math.abs(sinT * sinP);
        const ax = Math.abs(x);

        // Smooth forehead/brow plane framed cleanly beneath helmet & behind sunglasses
        z += gauss(y, 0.024, 0.014) * gauss(absX, 0.3, 0.36) * frontMask * 0.004;

        // Gentle orbital softness behind shield lens
        z -= gauss(y, 0.009, 0.015) * gauss(absX, 0.36, 0.19) * frontMask * 0.0055;

        // Clean lean cheekbones
        const cheek = gauss(y, -0.01, 0.024) * gauss(absX, 0.62, 0.24) * frontMask;
        z += cheek * 0.0045;
        x += Math.sign(x || 1) * cheek * 0.0035;

        // Smooth straight nose bridge -> rounded nasal tip projecting under lens cutout
        const noseCenter = gauss(x, 0, 0.014) * Math.pow(cosT, 4);
        const noseBridge = gauss(y, 0.008, 0.022) * noseCenter * 0.01;
        const noseTip = gauss(y, -0.012, 0.0125) * gauss(x, 0, 0.0145) * Math.pow(cosT, 5) * 0.019;
        const subnasal = gauss(y, -0.026, 0.0075) * gauss(x, 0, 0.019) * Math.pow(cosT, 4) * 0.0045;
        z += noseBridge + noseTip - subnasal;

        // Smooth, understated neutral closed lips (wide sigmas prevent crinkle aliasing)
        const mouthW = gauss(x, 0, 0.028) * Math.pow(cosT, 3.5);
        const upperLip = gauss(y, -0.036, 0.007) * mouthW * 0.0042;
        const mouthLine = gauss(y, -0.043, 0.0065) * mouthW * 0.0038;
        const lowerLip = gauss(y, -0.05, 0.0075) * mouthW * 0.004;
        const mentoCrease = gauss(y, -0.059, 0.007) * mouthW * 0.0032;
        z += upperLip - mouthLine + lowerLip - mentoCrease;

        // Clean athletic chin projection
        z += gauss(y, -0.072, 0.018) * gauss(x, 0, 0.028) * Math.pow(cosT, 3) * 0.009;

        // Facial shading & tones (visible when eyewear is off and beneath lens cutout)
        const faceMask = Math.pow(cosT, 2.2);

        // Subtle warm eyebrows (y ≈ 0.021, |x| ∈ [0.014, 0.038])
        const browMask =
          gauss(y, 0.021 - (ax - 0.024) * 0.08, 0.0045) *
          gauss(ax, 0.026, 0.0115) *
          faceMask *
          0.72;
        cr = lerpNum(cr, 0.55, browMask);
        cg = lerpNum(cg, 0.42, browMask);
        cb = lerpNum(cb, 0.36, browMask);

        // Calm almond eyes / lash line (y ≈ 0.009, |x| = 0.025)
        const eyeMask =
          gauss(y, 0.009, 0.0042) * gauss(ax, 0.025, 0.0072) * faceMask * 0.78;
        cr = lerpNum(cr, 0.38, eyeMask);
        cg = lerpNum(cg, 0.3, eyeMask);
        cb = lerpNum(cb, 0.28, eyeMask);

        // Soft nostril shadow beneath nose tip
        const nostrilMask =
          gauss(y, -0.024, 0.004) * gauss(ax, 0.0075, 0.0045) * Math.pow(cosT, 3) * 0.42;
        cr = lerpNum(cr, 0.62, nostrilMask);
        cg = lerpNum(cg, 0.46, nostrilMask);
        cb = lerpNum(cb, 0.42, nostrilMask);

        // Subtle muted rose-terracotta lips across y ∈ [-0.050, -0.033], |x| < 0.022
        const lipMask =
          gauss(y, -0.042, 0.0078) * gauss(ax, 0, 0.017) * Math.pow(cosT, 3) * 0.75;
        cr = lerpNum(cr, 0.84, lipMask);
        cg = lerpNum(cg, 0.62, lipMask);
        cb = lerpNum(cb, 0.58, lipMask);

        // Soft lip-part crease at y = -0.042
        const lipLineMask =
          gauss(y, -0.0425, 0.0024) * gauss(ax, 0, 0.0145) * Math.pow(cosT, 3.5) * 0.7;
        cr = lerpNum(cr, 0.64, lipLineMask);
        cg = lerpNum(cg, 0.45, lipLineMask);
        cb = lerpNum(cb, 0.43, lipLineMask);

        // Faint athletic cheek warmth
        const blushMask = gauss(y, -0.013, 0.018) * gauss(ax, 0.041, 0.016) * faceMask * 0.22;
        cr = lerpNum(cr, 1.0, blushMask);
        cg = lerpNum(cg, 0.86, blushMask);
        cb = lerpNum(cb, 0.82, blushMask);
      }

      // Clean submental underside tucking into neck with soft jaw shadow
      if (y < -0.068 && z < 0.035) {
        y += (0.035 - z) * 0.14;
        const underShadow = Math.min(1, (-0.068 - y) * 35) * 0.22;
        cr = lerpNum(cr, 0.74, underShadow);
        cg = lerpNum(cg, 0.68, underShadow);
        cb = lerpNum(cb, 0.66, underShadow);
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
 * Generates a neat cropped rear-only hair/nape cap strictly on the back hemisphere
 * (`|theta| >= 0.58 * PI`), mathematically guaranteeing zero overlap with the front face.
 */
function buildRearHairGeometry(): THREE.BufferGeometry {
  const latSegs = 10;
  const lonSegs = 18;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const thetaStart = Math.PI * 0.58;
  const thetaEnd = Math.PI * 1.42;
  const phiStart = Math.PI * 0.34;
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
      const cosT = Math.cos(theta); // always < -0.24 (strictly behind ears)

      const x = 0.077 * taper * sinP * sinT;
      const y = (cosP >= 0 ? 0.097 : 0.086) * cosP;
      const z = 0.098 * sinP * cosT;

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
 * Generates an open-bottom WorldTour Kamm-tail aero road helmet shell
 * with real ~22-24 cm EPS volume (`halfW = 0.099m`), sitting low (`rimY_front = 0.031m`)
 * just 1-2 mm above the sunglasses brow bar with zero forehead gap.
 */
function buildAeroHelmetShellGeometry(inflate: number = 0): THREE.BufferGeometry {
  const latSegs = 20;
  const lonSegs = 40;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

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

      const x = halfW * sinP * sinT;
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

      if (cosP > 0.72 && Math.abs(sinT) < 0.25) {
        y -= (cosP - 0.72) * 0.01;
      }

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
      // Outward CCW winding: at front, (c - a) x (b - a) = (-Y) x (+X) = +Z
      if (i > 0) indices.push(a, c, b);
      indices.push(b, c, d);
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
 * Generates an Oakley Sutro / Scicon Aeroshade-style oversized curved shield lens
 * with a clean inverted-V nose bridge cutout clearing the sculpted nose tip.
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
      const botY = -0.015 + noseArch + cheekSweep;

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
 * wearable aero helmet (with 5 longitudinal Venturi vents, rear exhausts, optional
 * UCI rainbow stripes & Y-straps) and wrap-around shield eyewear.
 * All three attach to `headAnchor` so head tracking moves them together while
 * allowing helmet and eyewear to be toggled or swapped independently.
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

  // 1. BARE HEAD BODY (neck, sculpted face with vertex colors, ears, rear hair)
  const headBodyGroup = new THREE.Group();
  headBodyGroup.name = 'bodyHead';
  headAnchor.add(headBodyGroup);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.051, 0.118, 16), skinMat);
  neck.position.set(0, -0.048, -0.042);
  neck.rotation.x = 0.62;
  neck.castShadow = castShadow;
  headBodyGroup.add(neck);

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

  // Strictly rear-only cropped dark hair cap (all vertices satisfy z < -0.015)
  if (!isHolo && !isRobo) {
    const hairMat = new THREE.MeshStandardMaterial({
      color: 0x241a14,
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const hairMesh = new THREE.Mesh(buildRearHairGeometry(), hairMat);
    hairMesh.name = 'riderHair';
    headBodyGroup.add(hairMesh);
  }

  // 2. WEARABLE AERO HELMET (5 longitudinal Venturi vents, rear exhausts, Y-straps)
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
        color: isLightHelmet ? 0xf1f5f9 : 0x1e293b,
        roughness: 0.72,
        metalness: 0.05,
      });

  const helmetGroup = new THREE.Group();
  helmetGroup.name = 'apparelHelmet';
  helmetGroup.position.set(0, 0.003, -0.003);
  helmetGroup.rotation.x = -0.05;
  headAnchor.add(helmetGroup);

  const outerShell = new THREE.Mesh(buildAeroHelmetShellGeometry(0), helmetMat);
  outerShell.name = 'helmetOuterShell';
  outerShell.castShadow = castShadow;
  helmetGroup.add(outerShell);

  // Inset EPS foam liner cleanly inside shell (never pokes through skin or outer shell)
  const epsLiner = new THREE.Mesh(buildAeroHelmetShellGeometry(-0.009), epsMat);
  epsLiner.name = 'helmetEpsLiner';
  helmetGroup.add(epsLiner);

  // Flush contoured crown accent stripe
  const stripeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.044, 0.102),
    new THREE.Vector3(0, 0.102, 0.05),
    new THREE.Vector3(0, 0.116, -0.025),
    new THREE.Vector3(0, 0.101, -0.1),
    new THREE.Vector3(0, 0.06, -0.141),
  ]);
  const stripeGeo = new THREE.TubeGeometry(stripeCurve, 22, 0.0085, 8, false);
  stripeGeo.scale(1.0, 0.36, 1);
  helmetGroup.add(new THREE.Mesh(stripeGeo, frameAccentMat));

  // 5 sleek parallel longitudinal Venturi vent slots curving over the crown
  const ventOffsets = [-0.054, -0.028, 0, 0.028, 0.054];
  for (const ox of ventOffsets) {
    const absNorm = Math.abs(ox) / 0.06;
    const crownDrop = absNorm * absNorm * 0.014;
    const frontDrop = absNorm * absNorm * 0.011;
    const sidePull = 1 - absNorm * 0.18;

    const ventCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ox * 0.86, 0.05 - frontDrop, 0.097 * sidePull),
      new THREE.Vector3(ox * 0.96, 0.092 - crownDrop, 0.058 * sidePull),
      new THREE.Vector3(ox, 0.113 - crownDrop * 1.15, 0.004),
      new THREE.Vector3(ox * 0.94, 0.106 - crownDrop * 1.08, -0.064),
    ]);
    const ventGeo = new THREE.TubeGeometry(ventCurve, 18, 0.0052, 6, false);
    ventGeo.scale(1.05, 0.42, 1);
    const ventStrip = new THREE.Mesh(ventGeo, epsMat);
    ventStrip.position.y += 0.0012;
    helmetGroup.add(ventStrip);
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

  // Ultra-slim flat webbing Y-split chinstraps attached to helmetGroup (so hiding helmet hides straps!)
  for (const s of [-1, 1]) {
    const frontAnchor = new THREE.Vector3(s * 0.074, 0.018, 0.021);
    const rearAnchor = new THREE.Vector3(s * 0.072, 0.006, -0.029);
    const splitter = new THREE.Vector3(s * 0.067, -0.032, -0.004);
    const underChin = new THREE.Vector3(s * 0.014, -0.082, 0.027);

    helmetGroup.add(
      buildAeroTubeSegment(frontAnchor, splitter, 0.001, 0.0068, 0.0068, strapMat, false, 6),
      buildAeroTubeSegment(rearAnchor, splitter, 0.001, 0.0068, 0.0068, strapMat, false, 6),
      buildAeroTubeSegment(splitter, underChin, 0.001, 0.0072, 0.0072, strapMat, false, 6),
    );
  }

  // 3. WEARABLE SHIELD EYEWEAR (sits 1-2 mm below helmet brow with zero forehead gap)
  const eyewearGroup = new THREE.Group();
  eyewearGroup.name = 'apparelEyewear';
  headAnchor.add(eyewearGroup);

  const frameBarMat = isHolo
    ? darkPartMat
    : new THREE.MeshStandardMaterial({
        color:
          apparel?.helmetHex && apparel.helmetHex > 0x808080
            ? 0xf8fafc
            : role === 'player'
              ? 0x0f172a
              : 0x1e293b,
        roughness: 0.34,
        metalness: 0.16,
      });

  const lensMesh = new THREE.Mesh(buildShieldLensGeometry(), visorMat);
  lensMesh.name = 'riderSunglasses';
  eyewearGroup.add(lensMesh);

  // Molded curved upper brow frame bar hugging top of shield lens
  const browPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const u = i / 16;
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
  }
  eyewearGroup.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(browPts), 22, 0.0044, 8, false),
      frameBarMat,
    ),
  );

  // Subtle dark nosepiece tucked strictly behind the lens resting on nasal bridge
  const nosePad = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.01, 0.008), darkPartMat);
  nosePad.position.set(0, 0.011, 0.086);
  eyewearGroup.add(nosePad);

  // Tapered temple arms routing cleanly outside the flat webbing straps over the ears
  for (const s of [-1, 1]) {
    const templeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.079, 0.023, 0.048),
      new THREE.Vector3(s * 0.082, 0.018, 0.01),
      new THREE.Vector3(s * 0.078, 0.008, -0.026),
    ]);
    eyewearGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(templeCurve, 10, 0.0038, 6, false), frameBarMat),
    );
  }

  return { headAnchor, headBodyGroup, helmetGroup, eyewearGroup };
}

/** Convenience wrapper returning the unified `headAnchor` group. */
export function buildProHeadAndHelmet(
  role: 'player' | 'ghost' | 'ambient',
  materials: CyclistMaterials,
  apparel?: ApparelCatalogItem,
): THREE.Group {
  return buildSeparatedHeadGear(role, materials, apparel).headAnchor;
}
