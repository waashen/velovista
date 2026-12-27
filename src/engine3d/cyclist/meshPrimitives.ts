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

/**
 * Right-handed (`det = +1`) segment alignment anchored to an anatomical dorsal hint
 * (`+Y` = `a -> b`, `+Z` = projected dorsal hint, `+X = Y × Z`).
 * Eliminates the `|dir.x| < 0.9` gimbal flip and L/R upside-down mirror bug.
 */
export function alignOrientedSegment(
  mesh: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  dorsalHint: THREE.Vector3,
  radiusScale: number = 1,
): void {
  mesh.position.lerpVectors(a, b, 0.5);
  const dir = _tmpDir.subVectors(b, a);
  const len = dir.length();
  if (len < 0.0005) return;
  dir.multiplyScalar(1 / len);

  _basisZ.copy(dorsalHint).addScaledVector(dir, -dorsalHint.dot(dir));
  if (_basisZ.lengthSq() < 1e-6) {
    const fallback = Math.abs(dir.z) < 0.9 ? _refZ : _refX;
    _basisZ.copy(fallback).addScaledVector(dir, -fallback.dot(dir));
  }
  _basisZ.normalize();
  _basisX.crossVectors(dir, _basisZ).normalize();
  _basisMat.makeBasis(_basisX, dir, _basisZ);
  mesh.quaternion.setFromRotationMatrix(_basisMat);
  mesh.scale.set(radiusScale, len, radiusScale);
}

/**
 * Anchors a sculpted dorsal scapula blade between the medial root of the scapular spine
 * (`medPos`), lateral acromion (`acPos`), and inferior angle (`infPos`) using a strictly
 * right-handed positive-scale basis so outward CCW normals are always preserved.
 */
export function alignScapulaBlade(
  mesh: THREE.Object3D,
  medPos: THREE.Vector3,
  acPos: THREE.Vector3,
  infPos: THREE.Vector3,
  dorsalHint: THREE.Vector3,
): void {
  mesh.position.lerpVectors(medPos, acPos, 0.5);
  const dir = _tmpDir.subVectors(acPos, medPos);
  const spineLen = dir.length();
  if (spineLen < 0.0005) return;
  dir.multiplyScalar(1 / spineLen);

  _basisZ.copy(dorsalHint).addScaledVector(dir, -dorsalHint.dot(dir));
  if (_basisZ.lengthSq() < 1e-6) {
    const fallback = Math.abs(dir.z) < 0.9 ? _refZ : _refX;
    _basisZ.copy(fallback).addScaledVector(dir, -fallback.dot(dir));
  }
  _basisZ.normalize();
  _basisX.crossVectors(dir, _basisZ).normalize();
  _basisMat.makeBasis(_basisX, dir, _basisZ);
  mesh.quaternion.setFromRotationMatrix(_basisMat);

  const bladeSpan = Math.max(0.08, medPos.distanceTo(infPos));
  mesh.scale.set(bladeSpan / 0.12, spineLen, 1);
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

export type SurfaceColorSampler = (t: number, theta: number) => [number, number, number];
export type MorphDeltaSampler = (t: number, theta: number) => [number, number, number];

/**
 * Attaches GPU relative morph targets (`position` AND `normal` deltas) so muscles
 * visibly bulge/shorten on contraction and slim/elongate on stretch with crisp
 * dynamic lighting at 60 fps and zero CPU buffer re-uploads.
 */
function attachRelativeMorphTargets(
  baseGeo: THREE.BufferGeometry,
  targetPositions: Float32Array[],
): void {
  if (targetPositions.length === 0) return;
  const basePos = baseGeo.attributes.position as THREE.BufferAttribute;
  const baseNorm = baseGeo.attributes.normal as THREE.BufferAttribute;
  const idx = baseGeo.getIndex();
  const count = basePos.array.length;

  baseGeo.morphTargetsRelative = true;
  baseGeo.morphAttributes.position = [];
  baseGeo.morphAttributes.normal = [];

  for (const tPos of targetPositions) {
    const tmpGeo = new THREE.BufferGeometry();
    tmpGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
    if (idx) tmpGeo.setIndex(idx);
    tmpGeo.computeVertexNormals();
    const tNorm = tmpGeo.attributes.normal as THREE.BufferAttribute;

    const deltaPos = new Float32Array(count);
    const deltaNorm = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      deltaPos[i] = tPos[i] - basePos.array[i];
      deltaNorm[i] = tNorm.array[i] - baseNorm.array[i];
    }

    baseGeo.morphAttributes.position.push(new THREE.Float32BufferAttribute(deltaPos, 3));
    baseGeo.morphAttributes.normal.push(new THREE.Float32BufferAttribute(deltaNorm, 3));
    tmpGeo.dispose();
  }
}

/**
 * Helper to loft an outward-wound anatomical limb or garment sub-slice
 * (`y ∈ [-0.5 + tStart, -0.5 + tEnd]`, `t ∈ [tStart, tEnd]`).
 * Keeps full anatomical cross-section radii at both ends (zero cone pinching),
 * always emits a vertex `color` attribute for seamless muscle/panel shading,
 * optionally attaches relative GPU muscle morph targets (`position` + `normal`),
 * and optionally adds separate flat end caps so wall normals stay smooth.
 */
export type LimbCapOptions = boolean | { start: boolean; end: boolean };

function loftLimb(
  slices: number,
  radialSegs: number,
  sample: (t: number, theta: number) => [number, number],
  tStart: number = 0,
  tEnd: number = 1,
  closeEnds: LimbCapOptions = true,
  colorSample?: SurfaceColorSampler,
  morphSamplers?: MorphDeltaSampler[],
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const morphCoords: number[][] = (morphSamplers ?? []).map(() => []);

  const pushVertex = (x: number, y: number, z: number, u: number, v: number, t: number, theta: number) => {
    const [cr, cg, cb] = colorSample ? colorSample(t, theta) : [1, 1, 1];
    positions.push(x, y, z);
    uvs.push(u, v);
    colors.push(cr, cg, cb);
    if (morphSamplers) {
      for (let m = 0; m < morphSamplers.length; m++) {
        const [dx, dy, dz] = morphSamplers[m](t, theta);
        morphCoords[m].push(x + dx, y + dy, z + dz);
      }
    }
  };

  for (let i = 0; i <= slices; i++) {
    const f = i / slices;
    const t = tStart + (tEnd - tStart) * f;
    const y = -0.5 + t;

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const [x, z] = sample(t, theta);
      pushVertex(x, y, z, u, f, t, theta);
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

  const closeStart = typeof closeEnds === 'boolean' ? closeEnds : closeEnds.start;
  const closeEnd = typeof closeEnds === 'boolean' ? closeEnds : closeEnds.end;

  if (closeStart) {
    // Bottom / proximal cap (y = -0.5 + tStart, outward normal -Y)
    const botCenterIdx = positions.length / 3;
    const yBot = -0.5 + tStart;
    pushVertex(0, yBot, 0, 0.5, 0.5, tStart, 0);
    const botRingStart = positions.length / 3;
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const [x, z] = sample(tStart, theta);
      pushVertex(x, yBot, z, 0.5 + Math.cos(theta) * 0.5, 0.5 + Math.sin(theta) * 0.5, tStart, theta);
    }
    for (let j = 0; j < radialSegs; j++) {
      indices.push(botCenterIdx, botRingStart + j, botRingStart + j + 1);
    }
  }

  if (closeEnd) {
    // Top / distal cap (y = -0.5 + tEnd, outward normal +Y)
    const topCenterIdx = positions.length / 3;
    const yTop = -0.5 + tEnd;
    pushVertex(0, yTop, 0, 0.5, 0.5, tEnd, 0);
    const topRingStart = positions.length / 3;
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const [x, z] = sample(tEnd, theta);
      pushVertex(x, yTop, z, 0.5 + Math.cos(theta) * 0.5, 0.5 + Math.sin(theta) * 0.5, tEnd, theta);
    }
    for (let j = 0; j < radialSegs; j++) {
      indices.push(topCenterIdx, topRingStart + j + 1, topRingStart + j);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  if (morphSamplers && morphSamplers.length > 0) {
    attachRelativeMorphTargets(
      geo,
      morphCoords.map((arr) => new Float32Array(arr)),
    );
  }
  return geo;
}

/**
 * CGTrader-inspired sculpted pro cyclist thigh (`y = -0.5` hip -> `+0.5` knee)
 * with 2 relative GPU morph targets shared 1:1 with bib shorts:
 * - Target 0 (`quadContract`): Rectus Femoris / Vastus Lateralis / VMO bulge & shorten proximally
 * - Target 1 (`hamstringPullAndQuadStretch`): quads slim & stretch distally while hamstrings swell & shorten
 */
export function buildCyclistThighGeometry(
  side: -1 | 1,
  inflate: number = 0,
  tStart: number = 0,
  tEnd: number = 1,
  closeEnds: LimbCapOptions = true,
  colorSample?: SurfaceColorSampler,
): THREE.BufferGeometry {
  const span = Math.max(0.01, tEnd - tStart);
  const slices = Math.max(4, Math.round(24 * span));
  const defaultColor: SurfaceColorSampler =
    inflate > 0
      ? () => [1, 1, 1]
      : (t, theta) => {
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);
          const anterior = Math.max(0, -sinT);
          const outboard = Math.max(0, side * cosT);
          const inboard = Math.max(0, -side * cosT);
          const sartoriusGroove =
            gauss(t, 0.72, 0.16) * gauss(inboard, 0.45, 0.16) * anterior * 0.08;
          const itGroove = gauss(t, 0.56, 0.24) * gauss(outboard, 0.72, 0.16) * 0.07;
          const quadPeak =
            gauss(t, 0.52, 0.22) * Math.pow(anterior, 1.4) * 0.045 +
            gauss(t, 0.74, 0.11) * inboard * anterior * 0.04;
          const patellarShadow = gauss(t, 0.94, 0.08) * 0.06;
          const s = Math.max(0.84, Math.min(1.06, 1 + quadPeak - sartoriusGroove - itGroove - patellarShadow));
          return [s, s * (1 - (sartoriusGroove + itGroove) * 0.15), s * (1 - (sartoriusGroove + itGroove) * 0.25)];
        };

  const quadContract: MorphDeltaSampler = (t, theta) => {
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const anterior = Math.max(0, -sinT);
    const posterior = Math.max(0, sinT);
    const outboard = Math.max(0, side * cosT);
    const inboard = Math.max(0, -side * cosT);
    const env = Math.sin(Math.max(0, Math.min(1, t)) * Math.PI);

    const dr =
      (gauss(t, 0.4, 0.22) * Math.pow(anterior, 1.2) * 0.0115 +
        gauss(t, 0.44, 0.21) * Math.pow(outboard, 1.3) * 0.009 +
        gauss(t, 0.73, 0.12) * Math.pow(inboard, 1.1) * Math.pow(anterior, 0.7) * 0.0085 -
        gauss(t, 0.44, 0.22) * posterior * 0.0025) *
      env;
    const dy = -0.024 * gauss(t, 0.48, 0.24) * env * (0.45 + 0.55 * anterior);
    return [cosT * dr * 0.92, dy, sinT * dr * 1.1];
  };

  const hamstringPullAndQuadStretch: MorphDeltaSampler = (t, theta) => {
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const anterior = Math.max(0, -sinT);
    const posterior = Math.max(0, sinT);
    const outboard = Math.max(0, side * cosT);
    const env = Math.sin(Math.max(0, Math.min(1, t)) * Math.PI);

    const dr =
      (gauss(t, 0.44, 0.22) * Math.pow(posterior, 1.25) * 0.0095 -
        gauss(t, 0.46, 0.24) * (anterior * 0.65 + outboard * 0.35) * 0.006) *
      env;
    const dy =
      (0.016 * gauss(t, 0.48, 0.24) * anterior - 0.018 * gauss(t, 0.44, 0.22) * posterior) * env;
    return [cosT * dr * 0.92, dy, sinT * dr * 1.1];
  };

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

      const baseR = 0.081 * (1 - Math.max(0, t) * 0.43) + inflate;
      const rectus = gauss(t, 0.42, 0.24) * Math.pow(anterior, 1.4) * 0.012;
      const vastusLat = gauss(t, 0.46, 0.22) * Math.pow(outboard, 1.5) * 0.01;
      const vmo = gauss(t, 0.74, 0.13) * Math.pow(inboard, 1.3) * Math.pow(anterior, 0.75) * 0.011;
      const hamstring = gauss(t, 0.44, 0.24) * Math.pow(posterior, 1.5) * 0.0085;
      // Anatomical Greater Trochanter lateral hip shelf rotating 1:1 with the femur
      const trochanter = Math.pow(outboard, 1.2) * gauss(t, 0.08, 0.14) * 0.015;
      const xShift = side * 0.014 * gauss(t, 0.06, 0.15);

      // Smooth hemispherical femoral-head dome when t < 0 (ball-and-socket hip joint!)
      let domeScale = 1;
      if (tStart < -0.01 && t < 0.03) {
        const dT = Math.max(0, Math.min(1, (t - tStart) / (0.03 - tStart)));
        domeScale = 0.22 + 0.78 * Math.sin(dT * Math.PI * 0.5);
      }

      const r = (baseR + rectus + vastusLat + vmo + hamstring + trochanter) * domeScale;
      return [xShift * domeScale + cosT * r * 0.92, sinT * r * 1.1];
    },
    tStart,
    tEnd,
    closeEnds,
    colorSample ?? defaultColor,
    [quadContract, hamstringPullAndQuadStretch],
  );
}

/**
 * CGTrader-inspired sculpted pro cyclist calf (`y = -0.5` knee -> `+0.5` ankle)
 * with 2 relative GPU morph targets shared 1:1 with socks:
 * - Target 0 (`calfContract`): twin Gastrocnemius heads bulge & hike proximally upward, Achilles tightens
 * - Target 1 (`calfStretch`): Gastrocnemius slims & stretches downward while anterior tibialis swells
 */
export function buildCyclistCalfGeometry(
  side: -1 | 1,
  inflate: number = 0,
  tStart: number = 0,
  tEnd: number = 1,
  closeEnds: boolean = true,
  colorSample?: SurfaceColorSampler,
): THREE.BufferGeometry {
  const span = Math.max(0.01, tEnd - tStart);
  const slices = Math.max(6, Math.round(28 * span));
  const defaultColor: SurfaceColorSampler =
    inflate > 0
      ? () => [1, 1, 1]
      : (t, theta) => {
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);
          const anterior = Math.max(0, -sinT);
          const posterior = Math.max(0, sinT);
          const calfSplit = gauss(t, 0.36, 0.14) * Math.pow(posterior, 3.2) * gauss(cosT, 0, 0.22) * 0.1;
          const achillesBorder =
            gauss(t, 0.78, 0.16) * posterior * gauss(Math.abs(cosT), 0.45, 0.2) * 0.08;
          const shinHighlight = gauss(t, 0.45, 0.28) * Math.pow(anterior, 2.2) * 0.045;
          const calfHighlight = gauss(t, 0.32, 0.14) * posterior * (1 - gauss(cosT, 0, 0.25)) * 0.04;
          const s = Math.max(0.84, Math.min(1.06, 1 + shinHighlight + calfHighlight - calfSplit - achillesBorder));
          return [s, s * 0.99, s * 0.97];
        };

  const calfContract: MorphDeltaSampler = (t, theta) => {
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const posterior = Math.max(0, sinT);
    const outboard = Math.max(0, side * cosT);
    const inboard = Math.max(0, -side * cosT);
    const env = Math.sin(Math.max(0, Math.min(1, t)) * Math.PI);

    const gastro =
      (gauss(t, 0.35, 0.14) * (0.45 + 0.55 * inboard) +
        gauss(t, 0.28, 0.13) * (0.45 + 0.55 * outboard)) *
      0.55 *
      Math.pow(posterior, 1.05) *
      0.0145;
    const achilles = t > 0.6 ? -gauss(t, 0.78, 0.14) * 0.0024 : 0;
    const dr = (gastro + achilles) * env;
    const dy = -0.028 * gauss(t, 0.34, 0.18) * env * (0.35 + 0.65 * posterior);
    return [cosT * dr * 0.89, dy, sinT * dr * 1.08];
  };

  const calfStretch: MorphDeltaSampler = (t, theta) => {
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const anterior = Math.max(0, -sinT);
    const posterior = Math.max(0, sinT);
    const env = Math.sin(Math.max(0, Math.min(1, t)) * Math.PI);

    const dr =
      (gauss(t, 0.34, 0.18) * Math.pow(anterior, 1.2) * 0.0042 -
        gauss(t, 0.34, 0.16) * Math.pow(posterior, 1.1) * 0.0052) *
      env;
    const dy = 0.022 * gauss(t, 0.36, 0.18) * env * (0.35 + 0.65 * posterior);
    return [cosT * dr * 0.89, dy, sinT * dr * 1.04];
  };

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

      const baseR = 0.045 * (1 - t * 0.39);
      const medialHead =
        gauss(t, 0.36, 0.145) * Math.pow(posterior, 1.1) * Math.pow(0.45 + 0.55 * inboard, 1.2) * 0.021;
      const lateralHead =
        gauss(t, 0.29, 0.13) * Math.pow(posterior, 1.1) * Math.pow(0.45 + 0.55 * outboard, 1.2) * 0.017;
      const splitGroove =
        gauss(t, 0.38, 0.12) * Math.pow(posterior, 4) * gauss(cosT, 0, 0.22) * 0.004;
      const malleolus = gauss(t, 0.9, 0.06) * Math.pow(Math.abs(cosT), 2) * 0.003;
      const shinFlat = anterior > 0.4 ? -anterior * gauss(t, 0.35, 0.25) * 0.003 : 0;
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
    colorSample ?? defaultColor,
    [calfContract, calfStretch],
  );
}

/** Sculpted pro upper arm with deltoid tie-in, bicep & posterior triceps horseshoe (`+Z`) + `armFlex` morph target. */
export function buildCyclistUpperArmGeometry(
  inflate: number = 0,
  tStart: number = 0,
  tEnd: number = 1,
  closeEnds: LimbCapOptions = true,
  colorSample?: SurfaceColorSampler,
): THREE.BufferGeometry {
  const span = Math.max(0.01, tEnd - tStart);
  const slices = Math.max(4, Math.round(18 * span));
  const defaultColor: SurfaceColorSampler =
    inflate > 0
      ? () => [1, 1, 1]
      : (t, theta) => {
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          const sulcus = gauss(cosT, 0, 0.18) * gauss(t, 0.5, 0.28) * 0.08;
          const deltoidPeak = gauss(t, 0.22, 0.15) * (1 - Math.abs(sinT) * 0.4) * 0.04;
          const tricepsPeak = gauss(t, 0.5, 0.18) * Math.max(0, sinT) * 0.045;
          const s = Math.max(0.86, Math.min(1.06, 1 + deltoidPeak + tricepsPeak - sulcus));
          return [s, s * 0.99, s * 0.97];
        };

  const armFlex: MorphDeltaSampler = (t, theta) => {
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const anterior = Math.max(0, -sinT);
    const posterior = Math.max(0, sinT);
    const env = Math.sin(Math.max(0, Math.min(1, t)) * Math.PI);

    const dr =
      (gauss(t, 0.44, 0.18) * Math.pow(anterior, 1.2) * 0.0065 +
        gauss(t, 0.48, 0.19) * Math.pow(posterior, 1.2) * 0.007 +
        gauss(t, 0.2, 0.15) * 0.0045) *
      env;
    const dy = -0.014 * env;
    return [cosT * dr * 0.94, dy, sinT * dr * 1.04];
  };

  return loftLimb(
    slices,
    18,
    (t, theta) => {
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const posterior = Math.max(0, sinT);
      const anterior = Math.max(0, -sinT);
      const baseR = 0.046 * (1 - Math.max(0, t) * 0.26);
      const deltoid = gauss(t, 0.18, 0.16) * 0.006;
      const bicep = gauss(t, 0.46, 0.18) * Math.pow(anterior, 1.3) * 0.004;
      const triceps = gauss(t, 0.5, 0.2) * Math.pow(posterior, 1.4) * 0.0065;

      // Smooth hemispherical deltoid dome when t < 0 (ball-and-socket shoulder joint!)
      let domeScale = 1;
      if (tStart < -0.01 && t < 0.03) {
        const dT = Math.max(0, Math.min(1, (t - tStart) / (0.03 - tStart)));
        domeScale = 0.24 + 0.76 * Math.sin(dT * Math.PI * 0.5);
      }

      const r = (baseR + deltoid + bicep + triceps + inflate) * domeScale;
      return [cosT * r * 0.94, sinT * r * 1.04];
    },
    tStart,
    tEnd,
    closeEnds,
    colorSample ?? defaultColor,
    [armFlex],
  );
}

/**
 * Sculpted S-curved anatomical clavicle (`t = 0` anterior sternoclavicular head ->
 * `t = 1` posterolateral acromial shelf). Oriented via `alignOrientedSegment` where
 * `+Z` is dorsal, `-Z` is ventral, and `side * cos(theta)` is superior (`+E_SUP`).
 */
export function buildCyclistClavicleGeometry(
  side: -1 | 1,
  inflate: number = 0,
  colorSample?: SurfaceColorSampler,
): THREE.BufferGeometry {
  const defaultColor: SurfaceColorSampler =
    inflate > 0
      ? () => [1, 1, 1]
      : (t, theta) => {
          const sinT = Math.sin(theta);
          const sup = side * Math.cos(theta);
          // Collarbone highlight along anterior-superior ridge & shaded supraclavicular hollow
          const ridge = gauss(t, 0.48, 0.34) * Math.max(0, -sinT) * 0.045;
          const hollow = gauss(t, 0.45, 0.25) * Math.max(0, sup) * Math.max(0, sinT) * 0.055;
          const s = Math.max(0.88, Math.min(1.06, 1 + ridge - hollow));
          return [s, s * 0.99, s * 0.97];
        };

  return loftLimb(
    12,
    16,
    (t, theta) => {
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const clampedT = Math.max(0, Math.min(1, t));
      const baseR = 0.018 + 0.008 * clampedT;
      const sup = Math.max(0, side * cosT);
      const trapRidge = gauss(clampedT, 0.56, 0.3) * sup * 0.006;
      const endRound =
        t < 0
          ? 0.4 + 0.6 * Math.cos(Math.min(1, -t / 0.1) * Math.PI * 0.45)
          : t > 1
            ? 0.4 + 0.6 * Math.cos(Math.min(1, (t - 1) / 0.08) * Math.PI * 0.45)
            : 1;
      const r = (baseR + trapRidge + inflate) * endRound;
      // Anatomical S-curve: medial 2/3 bows anteriorly (-Z), lateral 1/3 sweeps dorsally (+Z)
      const sCurveZ = -0.006 * Math.sin(clampedT * Math.PI * 1.45) + 0.002 * clampedT;
      return [cosT * r * 0.94, sCurveZ + sinT * r * 1.12];
    },
    -0.08,
    1.05,
    true,
    colorSample ?? defaultColor,
  );
}

/**
 * Sculpted dorsal scapula / shoulder-blade pad with raised scapular spine ridge,
 * spanning medial border (`t = 0`) to lateral acromion (`t = 1`). Aspect ratio keeps
 * outward normals clean (`meanDot > 0.7`) while gliding flush over the dorsal ribcage.
 */
export function buildCyclistScapulaGeometry(
  side: -1 | 1,
  inflate: number = 0,
  colorSample?: SurfaceColorSampler,
): THREE.BufferGeometry {
  const defaultColor: SurfaceColorSampler =
    inflate > 0
      ? () => [1, 1, 1]
      : (t, theta) => {
          const sinT = Math.sin(theta);
          const dorsalRidge = gauss(Math.cos(theta), 0, 0.36) * Math.max(0, sinT) * 0.045;
          const borderShadow = gauss(t, 0.12, 0.14) * 0.06;
          const s = Math.max(0.86, Math.min(1.06, 1 + dorsalRidge - borderShadow));
          return [s, s * 0.99, s * 0.97];
        };

  return loftLimb(
    12,
    18,
    (t, theta) => {
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const clampedT = Math.max(0, Math.min(1, t));
      const bladeArch = Math.sin(clampedT * Math.PI);
      const rx = 0.029 + 0.015 * bladeArch + inflate;
      const rz = 0.0145 + 0.003 * bladeArch + inflate;
      const spineRidge = Math.max(0, sinT) * gauss(cosT, 0, 0.36) * 0.0035 * (0.4 + 0.6 * clampedT);
      const endRound =
        t < 0
          ? 0.38 + 0.62 * Math.cos(Math.min(1, -t / 0.08) * Math.PI * 0.46)
          : t > 1
            ? 0.38 + 0.62 * Math.cos(Math.min(1, (t - 1) / 0.08) * Math.PI * 0.46)
            : 1;
      // Bias slightly toward inferior blade (-side * cosT > 0) while keeping origin deeply interior
      const xShift = -side * 0.008 * bladeArch;
      return [xShift + cosT * rx * endRound, sinT * (rz + spineRidge) * endRound];
    },
    -0.06,
    1.05,
    true,
    colorSample ?? defaultColor,
  );
}

/**
 * Oriented acromial-deltoid shoulder cap bridging smoothly from the bony AC roof (`t = 0`)
 * across the Glenohumeral (GH) humeral head into the proximal upper arm (`t = 1`).
 */
export function buildCyclistDeltoidCapGeometry(
  _side: -1 | 1,
  inflate: number = 0,
  colorSample?: SurfaceColorSampler,
): THREE.BufferGeometry {
  const defaultColor: SurfaceColorSampler =
    inflate > 0
      ? () => [1, 1, 1]
      : (t, theta) => {
          const sinT = Math.sin(theta);
          const crown = gauss(t, 0.42, 0.28) * 0.04;
          const groove = gauss(sinT, 0.1, 0.25) * gauss(t, 0.88, 0.16) * 0.05;
          const s = Math.max(0.88, Math.min(1.06, 1 + crown - groove));
          return [s, s * 0.99, s * 0.97];
        };

  return loftLimb(
    12,
    18,
    (t, theta) => {
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const clampedT = Math.max(0, Math.min(1, t));
      const baseR = 0.037 + 0.006 * Math.sin(clampedT * Math.PI);
      const endRound =
        t < 0
          ? 0.34 + 0.66 * Math.cos(Math.min(1, -t / 0.2) * Math.PI * 0.46)
          : t > 1
            ? 0.56 + 0.44 * Math.cos(Math.min(1, (t - 1) / 0.14) * Math.PI * 0.45)
            : 1;
      const r = (baseR + inflate) * endRound;
      return [cosT * r * 0.95, sinT * r * 1.04];
    },
    -0.18,
    1.12,
    true,
    colorSample ?? defaultColor,
  );
}

/**
 * Sculpted anatomical cervical neck segment (`t = 0` C7/T1 base inside collar ->
 * `t = 1` occiput/skull base) with rounded end domes so bending during deep
 * bunch sprints or aero tucks never reveals seams or clips the chest.
 */
export function buildCyclistNeckGeometry(): THREE.BufferGeometry {
  const neckColor: SurfaceColorSampler = (t, theta) => {
    const sinT = Math.sin(theta);
    // Subtle sternocleidomastoid highlight anteriorly & soft occipital shadow posteriorly
    const scm = gauss(Math.abs(Math.cos(theta)), 0.58, 0.24) * Math.max(0, -sinT) * 0.04;
    const napeShadow = Math.max(0, sinT) * 0.05;
    const collarAO = gauss(t, 0.04, 0.16) * 0.07;
    const s = Math.max(0.84, Math.min(1.06, 1 + scm - napeShadow - collarAO));
    return [s, s * 0.99, s * 0.96];
  };

  return loftLimb(
    14,
    16,
    (t, theta) => {
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const clampedT = Math.max(0, Math.min(1, t));
      const baseR = 0.043 - 0.005 * clampedT;
      let domeScale = 1;
      if (t < 0) {
        const d = Math.max(0, Math.min(1, (t + 0.35) / 0.35));
        domeScale = 0.3 + 0.7 * Math.sin(d * Math.PI * 0.5);
      } else if (t > 1) {
        const d = Math.max(0, Math.min(1, (1.12 - t) / 0.12));
        domeScale = 0.32 + 0.68 * Math.sin(d * Math.PI * 0.5);
      }
      const r = baseR * domeScale;
      return [cosT * r * 0.95, sinT * r * 1.05];
    },
    -0.35,
    1.12,
    true,
    neckColor,
  );
}

/** Sculpted pro forearm: defined brachioradialis/extensor ridge + `forearmFlex` morph target. */
export function buildCyclistForearmGeometry(inflate: number = 0): THREE.BufferGeometry {
  const defaultColor: SurfaceColorSampler = (t, theta) => {
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const ridge = gauss(t, 0.28, 0.18) * Math.max(0, Math.abs(cosT)) * 0.048;
    const groove = gauss(t, 0.46, 0.24) * gauss(sinT, 0.15, 0.16) * 0.08;
    const vein = gauss(t, 0.55, 0.25) * gauss(sinT, -0.55, 0.12) * 0.06;
    const s = Math.max(0.85, Math.min(1.06, 1 + ridge - groove - vein));
    return [s, s * 0.99, s * 0.96];
  };

  const forearmFlex: MorphDeltaSampler = (t, theta) => {
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const env = Math.sin(Math.max(0, Math.min(1, t)) * Math.PI);
    const dr = gauss(t, 0.26, 0.17) * (0.65 + 0.35 * Math.abs(cosT)) * 0.006 * env;
    const dy = -0.013 * env;
    return [cosT * dr, dy, sinT * dr * (1 - t * 0.2)];
  };

  return loftLimb(
    18,
    18,
    (t, theta) => {
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const baseR = 0.035 * (1 - t * 0.31);
      const brachio = gauss(t, 0.26, 0.18) * 0.0058;
      const r = baseR + brachio + inflate;
      const wristFlatten = 1 - t * 0.22;
      return [cosT * r * (0.96 + t * 0.1), sinT * r * wristFlatten];
    },
    0,
    1,
    true,
    defaultColor,
    [forearmFlex],
  );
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
  colorSample?: SurfaceColorSampler;
}

export const SPINE_LUMBAR_U = 0.24;
export const SPINE_THORACIC_U = 0.68;

function spinePoint(u: number): THREE.Vector3 {
  const y = 0.245 * u + Math.sin(u * Math.PI) * 0.044;
  const z = 0.475 * u - Math.sin(u * Math.PI) * 0.012;
  return new THREE.Vector3(0, y, z);
}

export const SPINE_LUMBAR_REST = spinePoint(SPINE_LUMBAR_U);
export const SPINE_THORACIC_REST = spinePoint(SPINE_THORACIC_U);

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/** Smooth 3-bone spine skin weights: `[pelvis, lumbar, thoracic]` summing to 1.0. */
export function computeSpineSkinWeights(u: number): [number, number, number] {
  if (u <= 0.1) return [1, 0, 0];
  if (u < 0.42) {
    const t = smoothstep01((u - 0.1) / 0.32);
    return [1 - t, t, 0];
  }
  if (u < 0.46) return [0, 1, 0];
  if (u < 0.82) {
    const t = smoothstep01((u - 0.46) / 0.36);
    return [0, 1 - t, t];
  }
  return [0, 0, 1];
}

export interface SpineRig {
  pelvisBone: THREE.Bone;
  lumbarBone: THREE.Bone;
  thoracicBone: THREE.Bone;
  skeleton: THREE.Skeleton;
}

/** Creates a 3-bone `Pelvis -> Lumbar -> Thoracic` spine skeleton matching `spinePoint(u)`. */
export function createSpineRig(prefix: string): SpineRig {
  const pelvisBone = new THREE.Bone();
  pelvisBone.name = `${prefix}SpinePelvis`;
  pelvisBone.position.set(0, 0, 0);

  const lumbarBone = new THREE.Bone();
  lumbarBone.name = `${prefix}SpineLumbar`;
  lumbarBone.position.copy(SPINE_LUMBAR_REST);
  pelvisBone.add(lumbarBone);

  const thoracicBone = new THREE.Bone();
  thoracicBone.name = `${prefix}SpineThoracic`;
  thoracicBone.position.subVectors(SPINE_THORACIC_REST, SPINE_LUMBAR_REST);
  lumbarBone.add(thoracicBone);

  // Update bone world matrices before Skeleton constructor computes boneInverses!
  pelvisBone.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([pelvisBone, lumbarBone, thoracicBone]);
  return { pelvisBone, lumbarBone, thoracicBone, skeleton };
}

/** Attaches smooth 3-bone spine `skinIndex` and `skinWeight` attributes to any torso-aligned geometry. */
export function attachSpineSkinningAttributes(
  geo: THREE.BufferGeometry,
  uFromPos: (x: number, y: number, z: number) => number,
): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const skinIndices = new Uint16Array(pos.count * 4);
  const skinWeights = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const u = uFromPos(pos.getX(i), pos.getY(i), pos.getZ(i));
    const [w0, w1, w2] = computeSpineSkinWeights(u);
    const o = i * 4;
    skinIndices[o] = 0;
    skinIndices[o + 1] = 1;
    skinIndices[o + 2] = 2;
    skinIndices[o + 3] = 0;
    skinWeights[o] = w0;
    skinWeights[o + 1] = w1;
    skinWeights[o + 2] = w2;
    skinWeights[o + 3] = 0;
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
}

/**
 * Sculpted anatomical pelvis & ischial-pubic saddle cradle authored in `pelvisFrame` space
 * (`(0,0,0)` = Mid-HJC, `x ∈ [±0.138+inflate]` iliac/acetabular breadth, `y ∈ [-0.049-inflate, +0.068+inflate]`
 * so inferior ischial/chamois floor rests cleanly ON the saddle top deck with zero rail penetration).
 */
export function buildCyclistPelvisGeometry(
  inflate: number = 0,
  colorSample?: SurfaceColorSampler,
): THREE.BufferGeometry {
  const latSegs = 18;
  const lonSegs = 28;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= latSegs; i++) {
    const v = i / latSegs; // 0 = +Y iliac crest, 1 = -Y ischial/pubic floor
    const phi = v * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);

    for (let j = 0; j <= lonSegs; j++) {
      const u = j / lonSegs;
      const theta = u * Math.PI * 2; // 0 = +Z anterior, PI/2 = +X left
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      // Anterior pubic arch narrows cleanly below HJC to clear inner thighs on saddle nose
      const pubicTaper = cosT > 0 && cosP < 0 ? 1 - 0.14 * cosT * -cosP : 1;
      const rx = (0.138 + inflate) * pubicTaper;
      const ry = (cosP >= 0 ? 0.068 : 0.049) + inflate;
      let rz = (cosT >= 0 ? 0.088 : 0.092) + inflate;

      // Subtle posterior sacral/gluteal fullness
      if (cosT < 0 && cosP > -0.45) {
        rz += gauss(Math.abs(sinT), 0.55, 0.28) * -cosT * 0.008;
      }

      // Slight lateral iliac crest flare near superior rim
      const iliacFlare = cosP > 0.2 ? gauss(cosP, 0.52, 0.28) * Math.abs(sinT) * 0.006 : 0;

      const x = (rx + iliacFlare) * sinP * sinT;
      const y = ry * cosP;
      const z = rz * sinP * cosT;

      positions.push(x, y, z);
      uvs.push(u, v);

      if (colorSample) {
        const [cr, cg, cb] = colorSample(v, theta);
        colors.push(cr, cg, cb);
      } else {
        const gluteCleft = cosT < 0 ? gauss(sinT, 0, 0.18) * -cosT * 0.07 : 0;
        const underAO = cosP < -0.5 ? (-cosP - 0.5) * 0.14 : 0;
        const s = Math.max(0.84, Math.min(1.04, 1 - gluteCleft - underAO));
        colors.push(s, s * 0.99, s * 0.97);
      }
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

function torsoProfile(
  u: number,
  includePockets: boolean,
): { halfX: number; dorsalR: number; ventralR: number } {
  let halfX: number;
  if (u < 0.28) {
    // True anatomical iliac crest breadth (0.138m) tapering via cosine S-curve to lean 0.115m waist
    const t = u / 0.28;
    halfX = 0.115 + 0.023 * (0.5 + 0.5 * Math.cos(t * Math.PI));
  } else if (u < 0.8) {
    // Lean athletic thoracic ribcage peaking at halfX = 0.136m so shoulders sit outside ribcage
    const t = (u - 0.28) / 0.52;
    halfX = 0.115 + Math.sin(Math.min(1, t) * Math.PI * 0.5) * 0.021;
  } else {
    const t = (u - 0.8) / 0.2;
    halfX = 0.136 - t * t * 0.078;
  }

  const gluteFullness = Math.exp(-Math.pow(u / 0.14, 2)) * 0.016;
  const pocketSwell = includePockets ? Math.exp(-Math.pow((u - 0.25) / 0.095, 2)) * 0.014 : 0;
  const baseDepth =
    u < 0.78
      ? 0.088 + Math.sin(Math.min(1, u / 0.78) * Math.PI * 0.78) * 0.032
      : 0.106 - ((u - 0.78) / 0.22) * 0.056;

  return {
    halfX,
    dorsalR: baseDepth * 0.96 + pocketSwell + gluteFullness,
    ventralR: baseDepth * 0.92,
  };
}

/**
 * Shared profile evaluator for adult athletic foot (`inflate = 0`) and pro road
 * cycling shoe shell (`inflate > 0`). Origin `(0, 0, 0)` sits directly on the
 * metatarsal ball-of-foot cleat axis; talocrural ankle axis sits at `(0, 0.068, -0.136)`.
 */
function loftFootProfile(
  side: -1 | 1,
  zMin: number,
  zMax: number,
  inflate: number,
  isShoeShell: boolean,
): THREE.BufferGeometry {
  const slices = 26;
  const radialSegs = 22;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const sample = (t: number, theta: number): [number, number, number] => {
    const z = zMin + (zMax - zMin) * t;
    // Rounded calcaneus heel & sleek rounded road toe tip without collapsing to zero
    const endRound = Math.pow(Math.max(0.06, Math.sin(t * Math.PI)), isShoeShell ? 0.2 : 0.24);

    // Width profile: narrow heel (25mm) -> sculpted arch (26mm) -> ball (38mm) -> tapered toes
    const heelW = 0.025 * Math.exp(-Math.pow((t - 0.16) / 0.22, 2));
    const ballW = 0.038 * Math.exp(-Math.pow((t - 0.66) / 0.26, 2));
    const archW = 0.026 * Math.exp(-Math.pow((t - 0.38) / 0.22, 2));
    const halfX = (Math.max(0.019, heelW, archW, ballW) + inflate) * endRound;

    // Slight medial big-toe fullness (-side * x is medial/inboard toward bike centerline)
    const medialShift = -side * 0.0038 * gauss(t, 0.78, 0.18);

    // Plantar sole line: 5mm heel lift, flat ball contact at z=0 (t≈0.68), gentle 4.5mm toe rocker
    const heelLift = Math.pow(Math.max(0, 1 - t / 0.42), 1.5) * 0.0055;
    const toeRocker = Math.pow(Math.max(0, (t - 0.78) / 0.22), 1.8) * 0.0045;
    const botY = heelLift + toeRocker - (isShoeShell ? 0.001 : 0);

    // Dorsal top profile
    let topY: number;
    if (isShoeShell) {
      // Cupped Achilles heel counter -> low-cut ankle collar dip -> sleek aero instep -> low toe box
      const heelCup = 0.056 * Math.exp(-Math.pow(t / 0.16, 2));
      const collarDip = -0.013 * gauss(t, 0.22, 0.075);
      const instep = 0.055 * gauss(t, 0.36, 0.22);
      const forefoot = 0.028 * Math.exp(-Math.pow((t - 0.68) / 0.26, 2));
      const toeBox = 0.019 * Math.exp(-Math.pow((t - 0.96) / 0.14, 2));
      topY = Math.max(0.02, heelCup, instep, forefoot, toeBox) + collarDip;
      // Blend smoothly at ends
      topY = botY + Math.max(0.013, (topY - botY) * (0.45 + 0.55 * endRound)) + inflate * 0.85;
    } else {
      // Bare foot: rises cleanly into talus/ankle neck around t=0.22 (z=-0.106), ramps to toes
      const ankleNeck = 0.06 * gauss(t, 0.22, 0.12);
      const instep = 0.05 * gauss(t, 0.37, 0.22);
      const forefoot = 0.024 * Math.exp(-Math.pow((t - 0.68) / 0.28, 2));
      const toeEnd = 0.015 * Math.exp(-Math.pow((t - 0.96) / 0.14, 2));
      topY = botY + Math.max(0.01, (Math.max(ankleNeck, instep, forefoot, toeEnd) - botY) * (0.48 + 0.52 * endRound));
    }

    const midY = (topY + botY) * 0.5;
    const halfY = Math.max(0.007, (topY - botY) * 0.5);

    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    // Flatten plantar sole crisply while keeping upper dorsal arch rounded
    const yShape = sinT < 0 ? -Math.pow(-sinT, 0.52) : Math.pow(sinT, 0.82);
    // Subtle medial plantar arch lift (inboard side = -side * cosT > 0)
    const archLift =
      sinT < -0.2 && -side * cosT > 0.2 ? gauss(t, 0.44, 0.16) * (-side * cosT) * 0.0055 : 0;

    // Subtle ankle malleolus contour on bare foot around t = 0.22
    const malleolus =
      !isShoeShell && Math.abs(cosT) > 0.6 ? gauss(t, 0.22, 0.06) * Math.abs(cosT) * 0.0025 : 0;

    return [
      medialShift + cosT * (halfX + malleolus),
      midY + yShape * halfY + archLift,
      z,
    ];
  };

  for (let i = 0; i <= slices; i++) {
    const t = i / slices;
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const [vx, vy, vz] = sample(t, theta);
      positions.push(vx, vy, vz);
      uvs.push(u, t);
      if (isShoeShell) {
        colors.push(1, 1, 1);
      } else {
        const shade = 0.96 + 0.04 * Math.sin(theta) - 0.05 * gauss(t, 0.22, 0.08) * (1 - Math.abs(Math.cos(theta)));
        colors.push(shade, shade * 0.99, shade * 0.97);
      }
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < slices; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      // Outward CCW winding: at theta=0 (+X), (b - a) x (c - a) = (+Y) x (+Z) = +X
      indices.push(a, b, c, b, d, c);
    }
  }

  // Rear heel cap (outward normal -Z)
  const rearCenterIdx = positions.length / 3;
  positions.push(0, 0.032, zMin);
  uvs.push(0.5, 0.5);
  colors.push(1, 1, 1);
  const rearRingStart = positions.length / 3;
  for (let j = 0; j <= radialSegs; j++) {
    const [vx, vy, vz] = sample(0, (j / radialSegs) * Math.PI * 2);
    positions.push(vx, vy, vz);
    uvs.push(0.5, 0.5);
    colors.push(1, 1, 1);
  }
  for (let j = 0; j < radialSegs; j++) {
    indices.push(rearCenterIdx, rearRingStart + j + 1, rearRingStart + j);
  }

  // Front toe cap (outward normal +Z)
  const frontCenterIdx = positions.length / 3;
  positions.push(-side * 0.004, 0.016, zMax);
  uvs.push(0.5, 0.5);
  colors.push(1, 1, 1);
  const frontRingStart = positions.length / 3;
  for (let j = 0; j <= radialSegs; j++) {
    const [vx, vy, vz] = sample(1, (j / radialSegs) * Math.PI * 2);
    positions.push(vx, vy, vz);
    uvs.push(0.5, 0.5);
    colors.push(1, 1, 1);
  }
  for (let j = 0; j < radialSegs; j++) {
    indices.push(frontCenterIdx, frontRingStart + j, frontRingStart + j + 1);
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
 * Sleek 228 mm sculpted bare anatomical adult foot (`z ∈ [-0.156, +0.072]`),
 * ball-of-foot cleat origin at `(0, 0, 0)`, ankle joint center at `(0, 0.056, -0.106)`.
 */
export function buildAnatomicalFootGeometry(side: -1 | 1): THREE.BufferGeometry {
  return loftFootProfile(side, -0.156, 0.072, 0, false);
}

/**
 * Sleek 236 mm sculpted pro carbon road shoe shell (`z ∈ [-0.162, +0.074]`,
 * `+3.5 mm` clearance outside bare foot) with cupped Achilles heel counter,
 * low-cut ankle collar, steeply ramped aero instep, and asymmetric forefoot.
 */
export function buildRoadShoeShellGeometry(side: -1 | 1): THREE.BufferGeometry {
  return loftFootProfile(side, -0.162, 0.074, 0.0035, true);
}

/**
 * Generates a parametrically lofted, smoothly arched pro cyclist torso in `torsoGroup` space,
 * featuring central thoracic spinal groove, scapular/latissimus contours, pectoral shelf,
 * optional waist compression creases & 3-pocket lower-back swell, and vertex `color` shading.
 */
export function buildCurvedTorsoGeometry(options: CurvedTorsoOptions = {}): THREE.BufferGeometry {
  const {
    sliceStart = 0,
    sliceEnd = 1,
    radialInflate = 0,
    closeEnds = true,
    includePockets = false,
    colorSample,
  } = options;
  const span = Math.max(0.01, sliceEnd - sliceStart);
  const slices = Math.max(8, Math.round(28 * span));
  const radialSegs = 32;

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const tangent = new THREE.Vector3();
  const sideAxis = new THREE.Vector3(1, 0, 0);
  const dorsalAxis = new THREE.Vector3();
  const pPrev = new THREE.Vector3();
  const pNext = new THREE.Vector3();

  const defaultTorsoColor: SurfaceColorSampler = (u, theta) => {
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const spinalShadow = sinT > 0 ? gauss(u, 0.64, 0.18) * gauss(cosT, 0, 0.18) * sinT * 0.08 : 0;
    const sternumShadow =
      sinT < 0 ? gauss(u, 0.68, 0.15) * gauss(cosT, 0, 0.16) * -sinT * 0.075 : 0;
    const pecHighlight =
      sinT < 0 ? gauss(u, 0.68, 0.12) * gauss(Math.abs(cosT), 0.44, 0.22) * -sinT * 0.04 : 0;
    const s = Math.max(0.86, Math.min(1.05, 1 + pecHighlight - spinalShadow - sternumShadow));
    return [s, s * 0.99, s * 0.98];
  };
  const sampleColor = colorSample ?? defaultTorsoColor;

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
    let extraVentral = 0;
    if (sinT > 0) {
      const dorsalMask = Math.pow(sinT, 2);
      // Central thoracic spinal groove (u = 0.45..0.84)
      extraDorsal -= gauss(u, 0.64, 0.17) * gauss(cosT, 0, 0.18) * dorsalMask * 0.0052;
      // Subtle twin latissimus planes flanking the spine (gliding scapulae provide main relief)
      extraDorsal += gauss(u, 0.66, 0.15) * gauss(Math.abs(cosT), 0.42, 0.24) * dorsalMask * 0.0025;
      // Subtle 3-pocket lower-back divider grooves (only on jersey shell)
      if (includePockets) {
        extraDorsal -= gauss(u, 0.26, 0.075) * gauss(Math.abs(cosT), 0.28, 0.07) * dorsalMask * 0.003;
      }
    } else {
      // Athletic pectoral shelf & subtle sternum midline cleft (CGTrader Slide 12)
      const ventralMask = Math.pow(-sinT, 1.5);
      extraVentral += gauss(u, 0.69, 0.13) * gauss(Math.abs(cosT), 0.44, 0.24) * ventralMask * 0.0085;
      extraVentral -= gauss(u, 0.69, 0.14) * gauss(cosT, 0, 0.16) * ventralMask * 0.0042;
      // Subtle horizontal waist fabric compression creases on jersey (u = 0.10..0.34)
      if (radialInflate > 0.002 && u >= 0.1 && u <= 0.36) {
        const env = Math.sin(((u - 0.1) / 0.26) * Math.PI);
        extraVentral += Math.sin(u * Math.PI * 24) * env * ventralMask * 0.0011;
      }
    }

    const xR = prof.halfX + radialInflate;
    const yR =
      (sinT >= 0 ? prof.dorsalR + extraDorsal : prof.ventralR + extraVentral) + radialInflate;

    return [
      center.x + cosT * xR,
      center.y + dorsalAxis.y * sinT * yR,
      center.z + dorsalAxis.z * sinT * yR,
    ];
  };

  const breathPositions: number[] = [];
  const aeroHunchPositions: number[] = [];
  const uprightExtendPositions: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const enableBreathMorph = sliceEnd > 0.5;
  const pushSpineWeight = (u: number) => {
    const [w0, w1, w2] = computeSpineSkinWeights(u);
    skinIndices.push(0, 1, 2, 0);
    skinWeights.push(w0, w1, w2, 0);
  };
  const pushTorsoVertex = (u: number, theta: number, f: number, useUVDisk: boolean = false) => {
    const [vx, vy, vz] = sampleTorsoRing(u, theta);
    const [cr, cg, cb] = sampleColor(u, theta);
    positions.push(vx, vy, vz);
    uvs.push(useUVDisk ? 0.5 + Math.cos(theta) * 0.5 : theta / (Math.PI * 2), useUVDisk ? 0.5 + Math.sin(theta) * 0.5 : f);
    colors.push(cr, cg, cb);
    pushSpineWeight(u);

    if (enableBreathMorph) {
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const ribEnv = gauss(u, 0.58, 0.2);
      const dx = cosT * 0.0055 * ribEnv;
      const dR = (sinT >= 0 ? 0.0035 : 0.0055) * ribEnv;
      breathPositions.push(
        vx + dx,
        vy + dorsalAxis.y * sinT * dR,
        vz + dorsalAxis.z * sinT * dR,
      );

      // Target 1: Aero/Sprint flexion — rounds upper thoracic back, elevates trapezius shelf,
      // compresses anterior chest inward, and narrows shoulder yoke slightly ("turtling")
      const upperEnv = gauss(u, 0.72, 0.22);
      const trapEnv = gauss(u, 0.91, 0.12);
      const dorsalHunch = sinT > 0 ? (0.014 * upperEnv + 0.01 * trapEnv) * sinT : 0;
      const chestCompress = sinT < 0 ? -0.008 * upperEnv * -sinT : 0;
      const aeroDR = dorsalHunch + chestCompress;
      const aeroDx = -0.008 * upperEnv * cosT;
      aeroHunchPositions.push(
        vx + aeroDx,
        vy + dorsalAxis.y * aeroDR,
        vz + dorsalAxis.z * aeroDR,
      );

      // Target 2: Upright extension — straightens thoracic arch, opens sternum/chest, relaxes traps
      const extEnv = gauss(u, 0.68, 0.2);
      const relaxTrap = gauss(u, 0.92, 0.1);
      const dorsalStraight = sinT > 0 ? (-0.014 * extEnv - 0.006 * relaxTrap) * sinT : 0;
      const chestOpen = sinT < 0 ? 0.008 * extEnv * -sinT : 0;
      const upDR = dorsalStraight + chestOpen;
      uprightExtendPositions.push(
        vx,
        vy + dorsalAxis.y * upDR,
        vz + dorsalAxis.z * upDR,
      );
    }
  };

  for (let i = 0; i <= slices; i++) {
    const f = i / slices;
    const u = sliceStart + (sliceEnd - sliceStart) * f;
    for (let j = 0; j <= radialSegs; j++) {
      const theta = (j / radialSegs) * Math.PI * 2;
      pushTorsoVertex(u, theta, f, false);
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
    const [bcr, bcg, bcb] = sampleColor(sliceStart, 0);
    positions.push(botCenter.x, botCenter.y, botCenter.z);
    uvs.push(0.5, 0.5);
    colors.push(bcr, bcg, bcb);
    pushSpineWeight(sliceStart);
    if (enableBreathMorph) {
      breathPositions.push(botCenter.x, botCenter.y, botCenter.z);
      aeroHunchPositions.push(botCenter.x, botCenter.y, botCenter.z);
      uprightExtendPositions.push(botCenter.x, botCenter.y, botCenter.z);
    }
    const botRingStart = positions.length / 3;
    for (let j = 0; j <= radialSegs; j++) {
      pushTorsoVertex(sliceStart, (j / radialSegs) * Math.PI * 2, 0, true);
    }
    for (let j = 0; j < radialSegs; j++) {
      indices.push(botCenterIdx, botRingStart + j + 1, botRingStart + j);
    }

    // Top cap (outward normal +tangent)
    const topCenter = spinePoint(sliceEnd);
    const topCenterIdx = positions.length / 3;
    const [tcr, tcg, tcb] = sampleColor(sliceEnd, 0);
    positions.push(topCenter.x, topCenter.y, topCenter.z);
    uvs.push(0.5, 0.5);
    colors.push(tcr, tcg, tcb);
    pushSpineWeight(sliceEnd);
    if (enableBreathMorph) {
      breathPositions.push(topCenter.x, topCenter.y, topCenter.z);
      aeroHunchPositions.push(topCenter.x, topCenter.y, topCenter.z);
      uprightExtendPositions.push(topCenter.x, topCenter.y, topCenter.z);
    }
    const topRingStart = positions.length / 3;
    for (let j = 0; j <= radialSegs; j++) {
      pushTorsoVertex(sliceEnd, (j / radialSegs) * Math.PI * 2, 1, true);
    }
    for (let j = 0; j < radialSegs; j++) {
      indices.push(topCenterIdx, topRingStart + j, topRingStart + j + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  if (enableBreathMorph) {
    attachRelativeMorphTargets(geo, [
      new Float32Array(breathPositions),
      new Float32Array(aeroHunchPositions),
      new Float32Array(uprightExtendPositions),
    ]);
  }
  return geo;
}
