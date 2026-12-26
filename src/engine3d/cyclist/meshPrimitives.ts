import * as THREE from 'three';

const UP_Y = new THREE.Vector3(0, 1, 0);
const _tmpDir = new THREE.Vector3();
const _basisX = new THREE.Vector3();
const _basisZ = new THREE.Vector3();
const _refX = new THREE.Vector3(1, 0, 0);
const _refZ = new THREE.Vector3(0, 0, 1);
const _basisMat = new THREE.Matrix4();

function gauss(x: number, center: number, sigma: number): number {
  const d = (x - center) / sigma;
  return Math.exp(-d * d);
}

/** Positions and orients a Y-aligned tube/cylinder mesh between two 3D points. */
export function alignSegmentBetween(
  mesh: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiusScale: number = 1,
): void {
  mesh.position.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5);

  const dir = _tmpDir.subVectors(b, a);
  const len = dir.length();
  if (len < 0.0005) return;
  dir.multiplyScalar(1 / len);
  mesh.quaternion.setFromUnitVectors(UP_Y, dir);
  mesh.scale.set(radiusScale, len, radiusScale);
}

/**
 * Positions and orients an anatomical limb or aero section between proximal `a`
 * (local y = -0.5) and distal `b` (local y = +0.5) with a sagittal-locked basis
 * (`+X` stays bike-left, `+Z` stays posterior/hamstring/calf/triceps, `-Z` anterior).
 */
export function alignLimbBetween(
  mesh: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiusScale: number = 1,
): void {
  mesh.position.lerpVectors(a, b, 0.5);
  const dir = _tmpDir.subVectors(b, a);
  const len = dir.length();
  if (len < 0.0005) return;
  dir.multiplyScalar(1 / len);
  const ref = Math.abs(dir.x) < 0.9 ? _refX : _refZ;
  _basisZ.crossVectors(ref, dir).normalize();
  _basisX.crossVectors(dir, _basisZ).normalize();
  _basisMat.makeBasis(_basisX, dir, _basisZ);
  mesh.quaternion.setFromRotationMatrix(_basisMat);
  mesh.scale.set(radiusScale, len, radiusScale);
}

/** Builds a tapered cylinder tube mesh aligned between two 3D endpoints. */
export function buildTubeSegment(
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

/**
 * Builds a laterally narrow, deep Kamm-tail / airfoil aero tube between two 3D points.
 * Orientation is locked with bike-lateral X axis so deep sections never twist.
 */
export function buildAeroTubeSegment(
  a: THREE.Vector3,
  b: THREE.Vector3,
  halfWidthX: number,
  chordA: number,
  chordB: number,
  material: THREE.Material,
  castShadow: boolean = true,
  radialSegments: number = 14,
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(0.5, 0.5, 1, radialSegments, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const widthX = halfWidthX * 2;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const chord = y >= 0 ? chordB : chordA;
    pos.setX(i, pos.getX(i) * widthX);
    pos.setZ(i, pos.getZ(i) * chord);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = castShadow;

  const dir = _tmpDir.subVectors(b, a);
  const len = dir.length();
  mesh.position.lerpVectors(a, b, 0.5);
  if (len >= 0.0005) {
    dir.multiplyScalar(1 / len);
    const ref = Math.abs(dir.x) < 0.9 ? _refX : _refZ;
    _basisZ.crossVectors(ref, dir).normalize();
    _basisX.crossVectors(dir, _basisZ).normalize();
    _basisMat.makeBasis(_basisX, dir, _basisZ);
    mesh.quaternion.setFromRotationMatrix(_basisMat);
    mesh.scale.set(1, len, 1);
  }
  return mesh;
}

/**
 * Helper to loft an outward-wound anatomical limb or garment sub-slice
 * (`y ∈ [-0.5 + tStart, -0.5 + tEnd]`, `t ∈ [tStart, tEnd]`).
 * Keeps full anatomical cross-section radii at both ends (zero cone pinching)
 * and optionally adds separate flat end caps so wall normals stay smooth.
 */
function loftLimb(
  slices: number,
  radialSegs: number,
  sample: (t: number, theta: number) => [number, number],
  tStart: number = 0,
  tEnd: number = 1,
  closeEnds: boolean = true,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= slices; i++) {
    const f = i / slices;
    const t = tStart + (tEnd - tStart) * f;
    const y = -0.5 + t;

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const [x, z] = sample(t, theta);
      positions.push(x, y, z);
      uvs.push(u, f);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < slices; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      // Outward CCW winding: at theta=0 (+X), (c - a) x (b - a) = (+Y) x (+Z) = +X
      indices.push(a, c, b, b, c, d);
    }
  }

  if (closeEnds) {
    // Bottom cap (y = -0.5 + tStart, outward normal -Y)
    const botCenterIdx = positions.length / 3;
    const yBot = -0.5 + tStart;
    positions.push(0, yBot, 0);
    uvs.push(0.5, 0.5);
    const botRingStart = positions.length / 3;
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const [x, z] = sample(tStart, theta);
      positions.push(x, yBot, z);
      uvs.push(0.5 + Math.cos(theta) * 0.5, 0.5 + Math.sin(theta) * 0.5);
    }
    for (let j = 0; j < radialSegs; j++) {
      indices.push(botCenterIdx, botRingStart + j, botRingStart + j + 1);
    }

    // Top cap (y = -0.5 + tEnd, outward normal +Y)
    const topCenterIdx = positions.length / 3;
    const yTop = -0.5 + tEnd;
    positions.push(0, yTop, 0);
    uvs.push(0.5, 0.5);
    const topRingStart = positions.length / 3;
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const [x, z] = sample(tEnd, theta);
      positions.push(x, yTop, z);
      uvs.push(0.5 + Math.cos(theta) * 0.5, 0.5 + Math.sin(theta) * 0.5);
    }
    for (let j = 0; j < radialSegs; j++) {
      indices.push(topCenterIdx, topRingStart + j + 1, topRingStart + j);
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
 * Tour de France sculpted pro cyclist thigh (`y = -0.5` hip -> `+0.5` knee).
 * With `alignLimbBetween`: `-Z` is anterior (Rectus Femoris / VMO), `+Z` is posterior (hamstrings),
 * `+X` is bike-left so `outboard = max(0, side * cosT)` and `inboard = max(0, -side * cosT)`.
 * Passing `[tStart, tEnd]` and `inflate` builds an exact zero-clip bib-short or gripper overlay.
 */
export function buildCyclistThighGeometry(
  side: -1 | 1,
  inflate: number = 0,
  tStart: number = 0,
  tEnd: number = 1,
  closeEnds: boolean = true,
): THREE.BufferGeometry {
  const span = Math.max(0.01, tEnd - tStart);
  const slices = Math.max(4, Math.round(24 * span));
  return loftLimb(
    slices,
    24,
    (t, theta) => {
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const anterior = Math.max(0, -sinT);
      const posterior = Math.max(0, sinT);
      const outboard = Math.max(0, side * cosT);
      const inboard = Math.max(0, -side * cosT);

      // Athletic taper from hip (0.081m) down to knee (0.046m)
      const baseR = 0.081 * (1 - t * 0.43) + inflate;

      // Quadriceps / Rectus Femoris anterior sweep
      const rectus = gauss(t, 0.42, 0.24) * Math.pow(anterior, 1.4) * 0.012;
      // Vastus Lateralis bold outer-thigh contour
      const vastusLat = gauss(t, 0.46, 0.22) * Math.pow(outboard, 1.5) * 0.01;
      // VMO (Vastus Medialis Obliquus) inner-lower teardrop just above the knee
      const vmo = gauss(t, 0.74, 0.13) * Math.pow(inboard, 1.3) * Math.pow(anterior, 0.75) * 0.011;
      // Hamstrings posterior fullness
      const hamstring = gauss(t, 0.44, 0.24) * Math.pow(posterior, 1.5) * 0.0085;

      const r = baseR + rectus + vastusLat + vmo + hamstring;
      // Slight athletic lateral compression (deeper front-to-back)
      const x = cosT * r * 0.92;
      const z = sinT * r * 1.1;
      return [x, z];
    },
    tStart,
    tEnd,
    closeEnds,
  );
}

/**
 * Tour de France sculpted pro cyclist calf (`y = -0.5` knee -> `+0.5` ankle).
 * Straight anterior shin crest (`-Z`) paired with high twin-headed diamond Gastrocnemius
 * (`+Z`, medial lower & fuller, lateral higher) tapering into a corded Achilles tendon.
 * Passing `[tStart, tEnd]` and `inflate` builds an exact zero-clip tall aero sock overlay.
 */
export function buildCyclistCalfGeometry(
  side: -1 | 1,
  inflate: number = 0,
  tStart: number = 0,
  tEnd: number = 1,
  closeEnds: boolean = true,
): THREE.BufferGeometry {
  const span = Math.max(0.01, tEnd - tStart);
  const slices = Math.max(4, Math.round(24 * span));
  return loftLimb(
    slices,
    24,
    (t, theta) => {
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const anterior = Math.max(0, -sinT);
      const posterior = Math.max(0, sinT);
      const outboard = Math.max(0, side * cosT);
      const inboard = Math.max(0, -side * cosT);

      // Lean structural taper from knee (0.045m) to ankle (0.0275m)
      const baseR = 0.045 * (1 - t * 0.39);

      // Twin-headed Gastrocnemius calf belly projecting rearward (+Z local)
      const medialHead =
        gauss(t, 0.36, 0.145) * Math.pow(posterior, 1.1) * Math.pow(0.45 + 0.55 * inboard, 1.2) * 0.021;
      const lateralHead =
        gauss(t, 0.29, 0.13) * Math.pow(posterior, 1.1) * Math.pow(0.45 + 0.55 * outboard, 1.2) * 0.017;
      // Subtle central split groove between the two gastrocnemius heads
      const splitGroove =
        gauss(t, 0.38, 0.12) * Math.pow(posterior, 4) * gauss(cosT, 0, 0.22) * 0.004;

      // Slight medial/lateral ankle malleolus bone contour near t = 0.90
      const malleolus = gauss(t, 0.9, 0.06) * Math.pow(Math.abs(cosT), 2) * 0.003;

      // Keep anterior shin crest crisp and flat/straight
      const shinFlat = anterior > 0.4 ? -anterior * gauss(t, 0.35, 0.25) * 0.003 : 0;

      // Corded Achilles tendon pinch on rear of lower calf (t = 0.62..0.95)
      const achillesPinch =
        t > 0.55 ? gauss(t, 0.78, 0.16) * (1 - posterior * 0.65) * 0.004 : 0;

      const r =
        Math.max(
          0.019,
          baseR + medialHead + lateralHead - splitGroove + malleolus + shinFlat - achillesPinch,
        ) + inflate;
      const x = cosT * r * 0.89;
      const z = sinT * r * (1.02 + posterior * 0.08);
      return [x, z];
    },
    tStart,
    tEnd,
    closeEnds,
  );
}

/** Sculpted pro upper arm with deltoid tie-in & posterior triceps horseshoe (`+Z`). */
export function buildCyclistUpperArmGeometry(
  inflate: number = 0,
  tStart: number = 0,
  tEnd: number = 1,
  closeEnds: boolean = true,
): THREE.BufferGeometry {
  const span = Math.max(0.01, tEnd - tStart);
  const slices = Math.max(4, Math.round(16 * span));
  return loftLimb(
    slices,
    18,
    (t, theta) => {
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const posterior = Math.max(0, sinT);
      const baseR = 0.046 * (1 - t * 0.26);
      const deltoid = gauss(t, 0.18, 0.16) * 0.006;
      const triceps = gauss(t, 0.5, 0.2) * Math.pow(posterior, 1.4) * 0.0065;
      const r = baseR + deltoid + triceps + inflate;
      return [cosT * r * 0.94, sinT * r * 1.04];
    },
    tStart,
    tEnd,
    closeEnds,
  );
}

/** Sculpted pro forearm: muscular brachioradialis tapering to a flattened oval wrist. */
export function buildCyclistForearmGeometry(inflate: number = 0): THREE.BufferGeometry {
  return loftLimb(16, 18, (t, theta) => {
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const baseR = 0.035 * (1 - t * 0.31);
    const brachio = gauss(t, 0.26, 0.18) * 0.0055;
    const r = baseR + brachio + inflate;
    // Flatten progressively into an athletic oval wrist (t -> 1)
    const wristFlatten = 1 - t * 0.22;
    return [cosT * r * (0.96 + t * 0.1), sinT * r * wristFlatten];
  });
}

/**
 * Builds an anatomical normalized (-0.5 proximal .. +0.5 distal along Y) limb mesh.
 * Retained for compatibility alongside specialized cyclist muscle builders.
 */
export function buildAnatomicalLimbGeometry(
  proximalR: number,
  peakR: number,
  distalR: number,
  peakT: number = 0.38,
  lateralScale: number = 1,
  sagittalScale: number = 1,
): THREE.LatheGeometry {
  const yPeak = -0.5 + Math.max(0.18, Math.min(0.75, peakT));
  const yPre = Math.max(-0.43, yPeak - 0.14);
  const yPost = Math.min(0.42, yPeak + 0.18);
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.001, -0.5),
    new THREE.Vector2(proximalR * 0.88, -0.46),
    new THREE.Vector2(proximalR, -0.4),
    new THREE.Vector2(proximalR * 0.55 + peakR * 0.45, yPre),
    new THREE.Vector2(peakR, yPeak),
    new THREE.Vector2(peakR * 0.62 + distalR * 0.38, yPost),
    new THREE.Vector2(distalR * 1.06, 0.36),
    new THREE.Vector2(distalR * 0.94, 0.46),
    new THREE.Vector2(0.001, 0.5),
  ];
  const geo = new THREE.LatheGeometry(pts, 20);
  if (lateralScale !== 1 || sagittalScale !== 1) {
    geo.scale(lateralScale, 1, sagittalScale);
    geo.computeVertexNormals();
  }
  return geo;
}

export function buildSculptedLimbGeometry(
  proximalR: number,
  peakR: number,
  distalR: number,
  peakT: number = 0.42,
): THREE.LatheGeometry {
  return buildAnatomicalLimbGeometry(proximalR, peakR, distalR, peakT);
}

export interface CurvedTorsoOptions {
  sliceStart?: number;
  sliceEnd?: number;
  radialInflate?: number;
  closeEnds?: boolean;
  includePockets?: boolean;
}

function spinePoint(u: number): THREE.Vector3 {
  const y = 0.245 * u + Math.sin(u * Math.PI) * 0.044;
  const z = 0.475 * u - Math.sin(u * Math.PI) * 0.012;
  return new THREE.Vector3(0, y, z);
}

function torsoProfile(
  u: number,
  includePockets: boolean,
): { halfX: number; dorsalR: number; ventralR: number } {
  let halfX: number;
  if (u < 0.22) {
    const t = u / 0.22;
    halfX = 0.124 - 0.01 * t;
  } else if (u < 0.82) {
    // Broad Tour de France shoulder yoke peaking near u = 0.76 (halfX = 0.168m)
    const t = (u - 0.22) / 0.6;
    halfX = 0.114 + Math.sin(Math.min(1, t / 0.9) * Math.PI * 0.54) * 0.054;
  } else {
    const t = (u - 0.82) / 0.18;
    halfX = 0.168 - t * t * 0.106;
  }

  const pocketSwell = includePockets ? Math.exp(-Math.pow((u - 0.25) / 0.095, 2)) * 0.014 : 0;
  const baseDepth =
    u < 0.78
      ? 0.088 + Math.sin(Math.min(1, u / 0.78) * Math.PI * 0.78) * 0.032
      : 0.106 - ((u - 0.78) / 0.22) * 0.056;

  return {
    halfX,
    dorsalR: baseDepth * 0.96 + pocketSwell,
    ventralR: baseDepth * 0.92,
  };
}

/**
 * Generates a parametrically lofted, smoothly arched pro cyclist torso in `torsoGroup` space,
 * featuring central thoracic spinal groove, scapular/latissimus contours, and optional
 * 3-pocket lower-back jersey swell (`includePockets: true` for jersey, `false` for bare body).
 */
export function buildCurvedTorsoGeometry(options: CurvedTorsoOptions = {}): THREE.BufferGeometry {
  const {
    sliceStart = 0,
    sliceEnd = 1,
    radialInflate = 0,
    closeEnds = true,
    includePockets = false,
  } = options;
  const span = Math.max(0.01, sliceEnd - sliceStart);
  const slices = Math.max(6, Math.round(24 * span));
  const radialSegs = 28;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const tangent = new THREE.Vector3();
  const sideAxis = new THREE.Vector3(1, 0, 0);
  const dorsalAxis = new THREE.Vector3();
  const pPrev = new THREE.Vector3();
  const pNext = new THREE.Vector3();

  const sampleTorsoRing = (u: number, theta: number): [number, number, number] => {
    const center = spinePoint(u);
    pPrev.copy(spinePoint(Math.max(0, u - 0.02)));
    pNext.copy(spinePoint(Math.min(1, u + 0.02)));
    tangent.subVectors(pNext, pPrev).normalize();
    dorsalAxis.crossVectors(tangent, sideAxis).normalize();

    const prof = torsoProfile(u, includePockets);
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    let extraDorsal = 0;
    if (sinT > 0) {
      const dorsalMask = Math.pow(sinT, 2);
      // Central thoracic spinal groove (u = 0.45..0.84)
      extraDorsal -= gauss(u, 0.64, 0.17) * gauss(cosT, 0, 0.18) * dorsalMask * 0.0052;
      // Twin scapular / latissimus dorsi muscle planes flanking the spine
      extraDorsal += gauss(u, 0.66, 0.15) * gauss(Math.abs(cosT), 0.42, 0.24) * dorsalMask * 0.0055;
      // Subtle 3-pocket lower-back divider grooves (only on jersey shell)
      if (includePockets) {
        extraDorsal -= gauss(u, 0.26, 0.075) * gauss(Math.abs(cosT), 0.28, 0.07) * dorsalMask * 0.003;
      }
    }

    const xR = prof.halfX + radialInflate;
    const yR = (sinT >= 0 ? prof.dorsalR + extraDorsal : prof.ventralR) + radialInflate;

    return [
      center.x + cosT * xR,
      center.y + dorsalAxis.y * sinT * yR,
      center.z + dorsalAxis.z * sinT * yR,
    ];
  };

  for (let i = 0; i <= slices; i++) {
    const f = i / slices;
    const u = sliceStart + (sliceEnd - sliceStart) * f;
    for (let j = 0; j <= radialSegs; j++) {
      const theta = (j / radialSegs) * Math.PI * 2;
      const [vx, vy, vz] = sampleTorsoRing(u, theta);
      positions.push(vx, vy, vz);
      uvs.push(j / radialSegs, f);
    }
  }

  const ringStride = radialSegs + 1;
  for (let i = 0; i < slices; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * ringStride + j;
      const b = a + 1;
      const c = a + ringStride;
      const d = c + 1;
      // Outward CCW winding: (b - a) x (c - a) = dorsalAxis x tangent = +X
      indices.push(a, b, c, b, d, c);
    }
  }

  if (closeEnds) {
    // Bottom cap (outward normal -tangent)
    const botCenter = spinePoint(sliceStart);
    const botCenterIdx = positions.length / 3;
    positions.push(botCenter.x, botCenter.y, botCenter.z);
    uvs.push(0.5, 0.5);
    const botRingStart = positions.length / 3;
    for (let j = 0; j <= radialSegs; j++) {
      const theta = (j / radialSegs) * Math.PI * 2;
      const [vx, vy, vz] = sampleTorsoRing(sliceStart, theta);
      positions.push(vx, vy, vz);
      uvs.push(0.5 + Math.cos(theta) * 0.5, 0.5 + Math.sin(theta) * 0.5);
    }
    for (let j = 0; j < radialSegs; j++) {
      indices.push(botCenterIdx, botRingStart + j + 1, botRingStart + j);
    }

    // Top cap (outward normal +tangent)
    const topCenter = spinePoint(sliceEnd);
    const topCenterIdx = positions.length / 3;
    positions.push(topCenter.x, topCenter.y, topCenter.z);
    uvs.push(0.5, 0.5);
    const topRingStart = positions.length / 3;
    for (let j = 0; j <= radialSegs; j++) {
      const theta = (j / radialSegs) * Math.PI * 2;
      const [vx, vy, vz] = sampleTorsoRing(sliceEnd, theta);
      positions.push(vx, vy, vz);
      uvs.push(0.5 + Math.cos(theta) * 0.5, 0.5 + Math.sin(theta) * 0.5);
    }
    for (let j = 0; j < radialSegs; j++) {
      indices.push(topCenterIdx, topRingStart + j, topRingStart + j + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
