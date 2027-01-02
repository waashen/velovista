import * as THREE from 'three';
import type { RiderGender } from '../../types/ride';
import { sampleSculptedHeadVertex } from './headAndHelmet';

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
      // Subtle outward-biased sock cuff elastic band & micro vertical knit rib relief on sock shell
      let sockRelief = 0;
      if (inflate > 0.002 && tStart >= 0.45 && tStart <= 0.6) {
        const cuffBand =
          t <= tStart + 0.048
            ? Math.sin(Math.min(1, Math.max(0, (t - tStart) / 0.048)) * Math.PI) * 0.0011 + 0.0004
            : 0;
        const knitRib = (Math.sin(theta * 24) * 0.5 + 0.5) * 0.00028;
        sockRelief = cuffBand + knitRib;
      }
      const rFinal = r + sockRelief;
      const x = cosT * rFinal * 0.89;
      const z = sinT * rFinal * (1.02 + posterior * 0.08);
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
      const baseR = 0.042 * (1 - Math.max(0, t) * 0.26);
      const deltoid = gauss(t, 0.18, 0.16) * 0.006;
      const bicep = gauss(t, 0.46, 0.18) * Math.pow(anterior, 1.3) * 0.0038;
      const triceps = gauss(t, 0.5, 0.2) * Math.pow(posterior, 1.4) * 0.0055;

      // Smooth hemispherical deltoid dome when t < 0 (ball-and-socket shoulder joint!)
      let domeScale = 1;
      if (tStart < -0.01 && t < 0.03) {
        const dT = Math.max(0, Math.min(1, (t - tStart) / (0.03 - tStart)));
        domeScale = 0.24 + 0.76 * Math.sin(dT * Math.PI * 0.5);
      } else if (tStart >= 0.4 && t < tStart + 0.08) {
        // Taper proximal end strictly inside the mid-bicep jersey cuff so it never pokes through
        const f = Math.max(0, Math.min(1, (t - tStart) / 0.08));
        domeScale = 0.78 + 0.22 * f;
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
 * Sculpted anatomical cervical neck segment (`t = 0` C7/T1 base -> `t = 1` occiput/skull base)
 * with rounded end domes so bending during deep sprints or aero tucks never reveals seams.
 */
export function buildCyclistNeckGeometry(): THREE.BufferGeometry {
  const neckColor: SurfaceColorSampler = (t, theta) => {
    const sinT = Math.sin(theta);
    // Subtle sternocleidomastoid highlight anteriorly & soft occipital shadow posteriorly
    const scm = gauss(Math.abs(Math.cos(theta)), 0.58, 0.24) * Math.max(0, -sinT) * 0.04;
    const napeShadow = Math.max(0, sinT) * 0.05;
    const collarAO = gauss(t, 0.04, 0.16) * 0.03;
    const s = Math.max(0.86, Math.min(1.06, 1 + scm - napeShadow - collarAO));
    return [s, s * 0.99, s * 0.96];
  };

  return loftLimb(
    14,
    18,
    (t, theta) => {
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const clampedT = Math.max(0, Math.min(1, t));
      const baseR = 0.049 - 0.005 * clampedT;
      const trapFlare = Math.pow(1 - clampedT, 1.6) * Math.abs(cosT) * 0.011;
      let domeScale = 1;
      if (t < 0) {
        const d = Math.max(0, Math.min(1, (t + 0.08) / 0.08));
        domeScale = 0.34 + 0.66 * Math.sin(d * Math.PI * 0.5);
      } else if (t > 1) {
        const d = Math.max(0, Math.min(1, (1.12 - t) / 0.12));
        domeScale = 0.34 + 0.66 * Math.sin(d * Math.PI * 0.5);
      }
      const r = baseR * domeScale;
      return [cosT * (r + trapFlare * domeScale) * 1.08, sinT * r * 0.92];
    },
    -0.08,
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
  scoopNeckline?: boolean;
  roundTopDome?: boolean;
  includeSleeves?: boolean;
  sleeveEndT?: number;
  sleeveRings?: number;
  neckRings?: number;
  includeHead?: boolean;
  includeFullArm?: boolean;
  includePelvisAndLegs?: boolean;
  includeFullLegs?: boolean;
  includeHands?: boolean;
  legEndT?: number;
  thighLengthM?: number;
  shinLengthM?: number;
  hipBoneIndices?: [number, number];
  gender?: RiderGender;
  colorSample?: SurfaceColorSampler;
  sleeveColorSample?: (
    side: -1 | 1,
    t: number,
    ant: number,
    post: number,
    lat: number,
    armpit: number,
  ) => [number, number, number];
  legColorSample?: (
    side: -1 | 1,
    t: number,
    cosA: number,
    sinA: number,
  ) => [number, number, number];
}

// Upper- & lower-body rest anatomy matching riderPose.ts for unified 21-bone humanoid / 8-bone jersey / 5-bone shorts binding
export const E_SUP_REST = new THREE.Vector3(0, 0.2227, 0.9749);
export const E_VENT_REST = new THREE.Vector3(0, -0.9749, 0.2227);
export const NECK_BASE_REST = new THREE.Vector3(0, 0.2593, 0.4455);
export const NECK_LENGTH_REST = 0.068;
export const HEAD_OFFSET_LOCAL = new THREE.Vector3(0, 0.044, 0.012);
export const Q_HEAD_REST = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), E_SUP_REST, E_VENT_REST),
);
export const HEAD_CENTER_REST = NECK_BASE_REST.clone()
  .addScaledVector(E_SUP_REST, NECK_LENGTH_REST)
  .add(HEAD_OFFSET_LOCAL.clone().applyQuaternion(Q_HEAD_REST));
export const UPPER_ARM_LEN_REST = 0.262;
export const FOREARM_LEN_REST = 0.216;
export const HJC_HALF_WIDTH = 0.09;
export const DEFAULT_THIGH_LEN_REST = 0.405;
export const DEFAULT_SHIN_LEN_REST = 0.385;
export const LEG_REST_DIR = new THREE.Vector3(0, -0.92, -0.39).normalize();
export const LEG_REST_ANT = new THREE.Vector3(0, 0, 1)
  .addScaledVector(LEG_REST_DIR, -LEG_REST_DIR.z)
  .normalize();
export const Q_LEG_REST = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(
    new THREE.Vector3(1, 0, 0),
    LEG_REST_DIR.clone().negate(),
    LEG_REST_ANT,
  ),
);
export const FOOT_ANKLE_TO_CLEAT_LOCAL = new THREE.Vector3(0, -0.056, 0.106);
export const HAND_WRIST_TO_PALM_LOCAL = new THREE.Vector3(0, 0, 0.022);
const SC_REST_R = new THREE.Vector3(-0.02, 0.185, 0.424);
const SC_REST_L = new THREE.Vector3(0.02, 0.185, 0.424);
const CLAV_REST_LEN = 0.138;
const CLAV_REST_HORIZ = -0.34;
const ARMHOLE_US = [0.71, 0.738, 0.766, 0.794, 0.822, 0.85, 0.88];
const TOTAL_NECK_RINGS = 8;

/**
 * Canonical bone-name mapping between VeloVista's 21-bone humanoid skeleton and
 * standard Mixamo/GLB humanoid rigs to keep a future `.glb` swap drop-in.
 */
export const HUMANOID_BONE_NAMES: Readonly<Record<string, string>> = {
  Pelvis: 'Hips',
  Lumbar: 'Spine',
  Thoracic: 'Spine2',
  ClavicleR: 'RightShoulder',
  UpperArmR: 'RightArm',
  ClavicleL: 'LeftShoulder',
  UpperArmL: 'LeftArm',
  Neck: 'Neck',
  Head: 'Head',
  ElbowR: 'RightForeArm',
  ElbowL: 'LeftForeArm',
  WristR: 'RightHand',
  WristL: 'LeftHand',
  HipR: 'RightUpLeg',
  HipL: 'LeftUpLeg',
  KneeR: 'RightLeg',
  KneeL: 'LeftLeg',
  AnkleR: 'RightFoot',
  AnkleL: 'LeftFoot',
  HandR: 'RightHandPalm',
  HandL: 'LeftHandPalm',
};

export function getRestClavicleDir(side: -1 | 1): THREE.Vector3 {
  const cLat = side * Math.cos(CLAV_REST_HORIZ);
  const cVent = Math.sin(CLAV_REST_HORIZ);
  return new THREE.Vector3(
    cLat,
    cVent * E_VENT_REST.y,
    cVent * E_VENT_REST.z,
  ).normalize();
}

/** Clean ~30° anatomical A-pose bind direction so bind-pose shoulder/underarm has zero self-intersection. */
export function getRestArmDir(side: -1 | 1): THREE.Vector3 {
  return new THREE.Vector3(
    side * 0.86,
    -0.36 * E_SUP_REST.y + 0.36 * E_VENT_REST.y,
    -0.36 * E_SUP_REST.z + 0.36 * E_VENT_REST.z,
  ).normalize();
}

function getRestAcromion(side: -1 | 1): THREE.Vector3 {
  const sc = side === -1 ? SC_REST_R : SC_REST_L;
  return sc.clone().addScaledVector(getRestClavicleDir(side), CLAV_REST_LEN);
}

function getRestGlenohumeral(side: -1 | 1): THREE.Vector3 {
  const ac = getRestAcromion(side);
  return ac.add(
    new THREE.Vector3(
      -0.006 * side,
      -0.024 * E_SUP_REST.y + 0.01 * E_VENT_REST.y,
      -0.024 * E_SUP_REST.z + 0.01 * E_VENT_REST.z,
    ),
  );
}

/**
 * Low-cut pro cycling crew neckline parameter `u` along the torso:
 * dorsal back (`sinT = +1`) stops cleanly at C7 (`0.948`), while the ventral
 * throat (`sinT = -1`) scoops down to the suprasternal notch (`0.908`).
 */
export function evaluateTorsoNecklineU(theta: number): number {
  return 0.928 + 0.02 * Math.sin(theta);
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
  if (u < 0.4) {
    const t = smoothstep01((u - 0.1) / 0.3);
    return [1 - t, t, 0];
  }
  if (u < 0.42) return [0, 1, 0];
  if (u < 0.7) {
    const t = smoothstep01((u - 0.42) / 0.28);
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

export interface UpperBodyRig extends SpineRig {
  clavicleBoneR: THREE.Bone;
  upperArmBoneR: THREE.Bone;
  clavicleBoneL: THREE.Bone;
  upperArmBoneL: THREE.Bone;
  neckBone: THREE.Bone;
}

export interface BodyUpperRig extends UpperBodyRig {
  headBone: THREE.Bone;
  elbowBoneR: THREE.Bone;
  elbowBoneL: THREE.Bone;
  wristBoneR: THREE.Bone;
  wristBoneL: THREE.Bone;
}

export interface CyclistHumanoidRig extends BodyUpperRig {
  hipBoneR: THREE.Bone;
  hipBoneL: THREE.Bone;
  kneeBoneR: THREE.Bone;
  kneeBoneL: THREE.Bone;
  ankleBoneR: THREE.Bone;
  ankleBoneL: THREE.Bone;
  handBoneR: THREE.Bone;
  handBoneL: THREE.Bone;
}

export interface BibShortsRig extends SpineRig {
  hipBoneR: THREE.Bone;
  hipBoneL: THREE.Bone;
}

function buildUpperBodyBones(prefix: string) {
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

  const clavicleBoneR = new THREE.Bone();
  clavicleBoneR.name = `${prefix}ClavicleR`;
  clavicleBoneR.position.subVectors(SC_REST_R, SPINE_THORACIC_REST);
  thoracicBone.add(clavicleBoneR);

  const upperArmBoneR = new THREE.Bone();
  upperArmBoneR.name = `${prefix}UpperArmR`;
  upperArmBoneR.position.subVectors(getRestGlenohumeral(-1), SC_REST_R);
  clavicleBoneR.add(upperArmBoneR);

  const clavicleBoneL = new THREE.Bone();
  clavicleBoneL.name = `${prefix}ClavicleL`;
  clavicleBoneL.position.subVectors(SC_REST_L, SPINE_THORACIC_REST);
  thoracicBone.add(clavicleBoneL);

  const upperArmBoneL = new THREE.Bone();
  upperArmBoneL.name = `${prefix}UpperArmL`;
  upperArmBoneL.position.subVectors(getRestGlenohumeral(1), SC_REST_L);
  clavicleBoneL.add(upperArmBoneL);

  const neckBone = new THREE.Bone();
  neckBone.name = `${prefix}Neck`;
  neckBone.position.subVectors(NECK_BASE_REST, SPINE_THORACIC_REST);
  thoracicBone.add(neckBone);

  return {
    pelvisBone,
    lumbarBone,
    thoracicBone,
    clavicleBoneR,
    upperArmBoneR,
    clavicleBoneL,
    upperArmBoneL,
    neckBone,
  };
}

/**
 * Creates a disjoint 8-bone upper-body skeleton (`Pelvis -> Lumbar -> Thoracic ->
 * ClavicleR/L -> UpperArmR/L`, `Thoracic -> Neck`) matching `spinePoint(u)`,
 * `SC_REST`, `GH_REST`, and `NECK_BASE_REST`.
 */
export function createUpperBodyRig(prefix: string): UpperBodyRig {
  const b = buildUpperBodyBones(prefix);
  // Update world matrices BEFORE Skeleton constructor computes boneInverses!
  b.pelvisBone.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([
    b.pelvisBone,
    b.lumbarBone,
    b.thoracicBone,
    b.clavicleBoneR,
    b.upperArmBoneR,
    b.clavicleBoneL,
    b.upperArmBoneL,
    b.neckBone,
  ]);
  return { ...b, skeleton };
}

/**
 * Creates a unified 13-bone upper-body skeleton extending `UpperBodyRig` with
 * `Head` (index 8), `ElbowR` (9), `ElbowL` (10), `WristR` (11), and `WristL` (12).
 */
export function createBodyUpperRig(prefix: string): BodyUpperRig {
  const b = buildUpperBodyBones(prefix);

  const headBone = new THREE.Bone();
  headBone.name = `${prefix}Head`;
  headBone.position.subVectors(HEAD_CENTER_REST, NECK_BASE_REST);
  b.neckBone.add(headBone);

  const elbowBoneR = new THREE.Bone();
  elbowBoneR.name = `${prefix}ElbowR`;
  elbowBoneR.position.copy(getRestArmDir(-1)).multiplyScalar(UPPER_ARM_LEN_REST);
  b.upperArmBoneR.add(elbowBoneR);

  const elbowBoneL = new THREE.Bone();
  elbowBoneL.name = `${prefix}ElbowL`;
  elbowBoneL.position.copy(getRestArmDir(1)).multiplyScalar(UPPER_ARM_LEN_REST);
  b.upperArmBoneL.add(elbowBoneL);

  const wristBoneR = new THREE.Bone();
  wristBoneR.name = `${prefix}WristR`;
  wristBoneR.position.copy(getRestArmDir(-1)).multiplyScalar(FOREARM_LEN_REST);
  elbowBoneR.add(wristBoneR);

  const wristBoneL = new THREE.Bone();
  wristBoneL.name = `${prefix}WristL`;
  wristBoneL.position.copy(getRestArmDir(1)).multiplyScalar(FOREARM_LEN_REST);
  elbowBoneL.add(wristBoneL);

  // Update world matrices BEFORE Skeleton constructor computes boneInverses!
  b.pelvisBone.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([
    b.pelvisBone,
    b.lumbarBone,
    b.thoracicBone,
    b.clavicleBoneR,
    b.upperArmBoneR,
    b.clavicleBoneL,
    b.upperArmBoneL,
    b.neckBone,
    headBone,
    elbowBoneR,
    elbowBoneL,
    wristBoneR,
    wristBoneL,
  ]);
  return {
    ...b,
    headBone,
    elbowBoneR,
    elbowBoneL,
    wristBoneR,
    wristBoneL,
    skeleton,
  };
}

/**
 * Creates the canonical 21-bone humanoid skeleton covering head, neck, torso,
 * shoulders, arms, hands, pelvis, hips, knees, and ankles (GLB-ready layout).
 */
export function createCyclistHumanoidRig(
  prefix: string,
  thighLen: number = DEFAULT_THIGH_LEN_REST,
  shinLen: number = DEFAULT_SHIN_LEN_REST,
): CyclistHumanoidRig {
  const b = buildUpperBodyBones(prefix);

  const headBone = new THREE.Bone();
  headBone.name = `${prefix}Head`;
  headBone.position.subVectors(HEAD_CENTER_REST, NECK_BASE_REST);
  b.neckBone.add(headBone);

  const elbowBoneR = new THREE.Bone();
  elbowBoneR.name = `${prefix}ElbowR`;
  elbowBoneR.position.copy(getRestArmDir(-1)).multiplyScalar(UPPER_ARM_LEN_REST);
  b.upperArmBoneR.add(elbowBoneR);

  const elbowBoneL = new THREE.Bone();
  elbowBoneL.name = `${prefix}ElbowL`;
  elbowBoneL.position.copy(getRestArmDir(1)).multiplyScalar(UPPER_ARM_LEN_REST);
  b.upperArmBoneL.add(elbowBoneL);

  const wristBoneR = new THREE.Bone();
  wristBoneR.name = `${prefix}WristR`;
  wristBoneR.position.copy(getRestArmDir(-1)).multiplyScalar(FOREARM_LEN_REST);
  elbowBoneR.add(wristBoneR);

  const wristBoneL = new THREE.Bone();
  wristBoneL.name = `${prefix}WristL`;
  wristBoneL.position.copy(getRestArmDir(1)).multiplyScalar(FOREARM_LEN_REST);
  elbowBoneL.add(wristBoneL);

  const hipBoneR = new THREE.Bone();
  hipBoneR.name = `${prefix}HipR`;
  hipBoneR.position.set(-HJC_HALF_WIDTH, 0, 0);
  b.pelvisBone.add(hipBoneR);

  const hipBoneL = new THREE.Bone();
  hipBoneL.name = `${prefix}HipL`;
  hipBoneL.position.set(HJC_HALF_WIDTH, 0, 0);
  b.pelvisBone.add(hipBoneL);

  const kneeBoneR = new THREE.Bone();
  kneeBoneR.name = `${prefix}KneeR`;
  kneeBoneR.position.copy(LEG_REST_DIR).multiplyScalar(thighLen);
  hipBoneR.add(kneeBoneR);

  const kneeBoneL = new THREE.Bone();
  kneeBoneL.name = `${prefix}KneeL`;
  kneeBoneL.position.copy(LEG_REST_DIR).multiplyScalar(thighLen);
  hipBoneL.add(kneeBoneL);

  const ankleBoneR = new THREE.Bone();
  ankleBoneR.name = `${prefix}AnkleR`;
  ankleBoneR.position.copy(LEG_REST_DIR).multiplyScalar(shinLen);
  kneeBoneR.add(ankleBoneR);

  const ankleBoneL = new THREE.Bone();
  ankleBoneL.name = `${prefix}AnkleL`;
  ankleBoneL.position.copy(LEG_REST_DIR).multiplyScalar(shinLen);
  kneeBoneL.add(ankleBoneL);

  const handBoneR = new THREE.Bone();
  handBoneR.name = `${prefix}HandR`;
  handBoneR.position.set(0, 0, 0);
  wristBoneR.add(handBoneR);

  const handBoneL = new THREE.Bone();
  handBoneL.name = `${prefix}HandL`;
  handBoneL.position.set(0, 0, 0);
  wristBoneL.add(handBoneL);

  // Update world matrices BEFORE Skeleton constructor computes boneInverses!
  b.pelvisBone.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([
    b.pelvisBone,
    b.lumbarBone,
    b.thoracicBone,
    b.clavicleBoneR,
    b.upperArmBoneR,
    b.clavicleBoneL,
    b.upperArmBoneL,
    b.neckBone,
    headBone,
    elbowBoneR,
    elbowBoneL,
    wristBoneR,
    wristBoneL,
    hipBoneR,
    hipBoneL,
    kneeBoneR,
    kneeBoneL,
    ankleBoneR,
    ankleBoneL,
    handBoneR,
    handBoneL,
  ]);
  return {
    ...b,
    headBone,
    elbowBoneR,
    elbowBoneL,
    wristBoneR,
    wristBoneL,
    hipBoneR,
    hipBoneL,
    kneeBoneR,
    kneeBoneL,
    ankleBoneR,
    ankleBoneL,
    handBoneR,
    handBoneL,
    skeleton,
  };
}

/**
 * Creates a disjoint 5-bone skeleton for the unified `bibShortsShell`
 * (`Pelvis -> Lumbar -> Thoracic`, `Pelvis -> HipR/L`).
 */
export function createBibShortsRig(prefix: string): BibShortsRig {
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

  const hipBoneR = new THREE.Bone();
  hipBoneR.name = `${prefix}HipR`;
  hipBoneR.position.set(-HJC_HALF_WIDTH, 0, 0);
  pelvisBone.add(hipBoneR);

  const hipBoneL = new THREE.Bone();
  hipBoneL.name = `${prefix}HipL`;
  hipBoneL.position.set(HJC_HALF_WIDTH, 0, 0);
  pelvisBone.add(hipBoneL);

  pelvisBone.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([
    pelvisBone,
    lumbarBone,
    thoracicBone,
    hipBoneR,
    hipBoneL,
  ]);
  return { pelvisBone, lumbarBone, thoracicBone, hipBoneR, hipBoneL, skeleton };
}

/**
 * Builds a single merged `BufferGeometry` for the sculpted bare hood-grip hand
 * (metacarpal palm, 4 articulated two-segment fingers, opposable thumb) in
 * local hand space (origin at palm center, matching `gloveRight/Left`).
 */
export function buildBareHandBufferGeometry(side: -1 | 1): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const mat = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const sc = new THREE.Vector3(1, 1, 1);
  const v = new THREE.Vector3();

  const append = (sub: THREE.BufferGeometry, posX: number, posY: number, posZ: number, rotX: number, rotY: number, rotZ: number, shade: number = 1) => {
    e.set(rotX, rotY, rotZ);
    q.setFromEuler(e);
    p.set(posX, posY, posZ);
    mat.compose(p, q, sc);
    const sPos = sub.attributes.position as THREE.BufferAttribute;
    const sUv = sub.attributes.uv as THREE.BufferAttribute | undefined;
    const base = positions.length / 3;
    for (let i = 0; i < sPos.count; i++) {
      v.fromBufferAttribute(sPos, i).applyMatrix4(mat);
      positions.push(v.x, v.y, v.z);
      uvs.push(sUv ? sUv.getX(i) : 0.5, sUv ? sUv.getY(i) : 0.5);
      colors.push(shade, shade * 0.99, shade * 0.97);
    }
    const sIdx = sub.getIndex();
    if (sIdx) {
      for (let i = 0; i < sIdx.count; i++) {
        indices.push(base + sIdx.getX(i));
      }
    } else {
      for (let i = 0; i < sPos.count; i++) {
        indices.push(base + i);
      }
    }
    sub.dispose();
  };

  // Broad rounded metacarpal palm
  append(new THREE.BoxGeometry(0.042, 0.016, 0.046), 0, 0.002, 0.004, 0, 0, 0, 0.98);

  // 4 distinct articulated bare fingers (index -> little from inboard to outboard)
  const fingerSpecs: Array<{ lenProx: number; lenDist: number; r: number; t: number }> = [
    { lenProx: 0.024, lenDist: 0.022, r: 0.0056, t: -0.78 },
    { lenProx: 0.027, lenDist: 0.024, r: 0.0058, t: -0.26 },
    { lenProx: 0.025, lenDist: 0.022, r: 0.0054, t: 0.26 },
    { lenProx: 0.02, lenDist: 0.018, r: 0.0046, t: 0.78 },
  ];
  for (const spec of fingerSpecs) {
    const fx = -side * (-spec.t) * 0.0185;
    append(
      new THREE.CapsuleGeometry(spec.r, spec.lenProx, 5, 8),
      fx,
      0.001,
      0.027 + spec.lenProx * 0.5,
      Math.PI / 2 + 0.14,
      0,
      0,
      1.0,
    );
    append(
      new THREE.CapsuleGeometry(spec.r * 0.88, spec.lenDist, 5, 8),
      fx - side * 0.002,
      -0.003 - spec.lenDist * 0.48,
      0.027 + spec.lenProx + 0.005,
      0.28,
      0,
      0,
      0.96,
    );
  }

  // Opposable bare thumb hooking inboard around the inner hood horn
  append(
    new THREE.CapsuleGeometry(0.0066, 0.022, 5, 8),
    -side * 0.031,
    -0.001,
    0.013,
    Math.PI / 2 - 0.12,
    0,
    side * 0.72,
    0.99,
  );
  append(
    new THREE.CapsuleGeometry(0.0058, 0.018, 5, 8),
    -side * 0.04,
    -0.01,
    0.026,
    0.42,
    0,
    side * 0.22,
    0.96,
  );

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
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
  } else if (u < 0.82) {
    // Athletic thoracic ribcage peaking at halfX = 0.144m for thick clavicle/deltoid base
    const t = (u - 0.28) / 0.54;
    halfX = 0.115 + Math.sin(Math.min(1, t) * Math.PI * 0.5) * 0.029;
  } else {
    // Smooth Hermite S-curve keeping generous clavicle/trapezius width (0.123m @ u=0.88, 0.088m @ u=0.928)
    const t = Math.min(1, (u - 0.82) / 0.16);
    const s = t * t * (3 - 2 * t);
    halfX = 0.144 - s * 0.072;
  }

  const gluteFullness = Math.exp(-Math.pow(u / 0.14, 2)) * 0.016;
  const pocketSwell = includePockets ? Math.exp(-Math.pow((u - 0.25) / 0.095, 2)) * 0.014 : 0;
  const baseDepth =
    u < 0.78
      ? 0.088 + Math.sin(Math.min(1, u / 0.78) * Math.PI * 0.78) * 0.032
      : 0.106 - ((u - 0.78) / 0.22) * 0.034;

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

function headAngleFromRingIndex(j: number, radialSegs: number): number {
  const half = radialSegs / 2;
  const frontJ = (radialSegs * 3) / 4; // 36 for radialSegs = 48
  let dj = j - frontJ;
  if (dj > half) dj -= radialSegs;
  if (dj < -half) dj += radialSegs;
  const s = dj / half; // -1..+1, 0 = front face
  return Math.sign(s) * Math.pow(Math.abs(s), 1.35) * Math.PI;
}

function neckHeadJoinPhi(thetaHead: number): number {
  const sinT = Math.sin(thetaHead);
  const cosT = Math.cos(thetaHead);
  // Front (under-chin throat) ~0.90*PI, sides (jaw angle/SCM) ~0.74*PI, back (muscular nape) ~0.72*PI
  return (0.81 + 0.09 * cosT - 0.07 * sinT * sinT) * Math.PI;
}

function evalTorsoNeckRingBase(
  u: number,
  theta: number,
  includePockets: boolean,
  inflate: number,
): [number, number, number] {
  const center = spinePoint(u);
  const pPrev = spinePoint(Math.max(0, u - 0.02));
  const pNext = spinePoint(Math.min(1, u + 0.02));
  const tangent = new THREE.Vector3().subVectors(pNext, pPrev).normalize();
  const dorsalAxis = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(1, 0, 0)).normalize();

  const prof = torsoProfile(u, includePockets);
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);

  let extraDorsal = 0;
  let extraVentral = 0;
  if (sinT > 0) {
    const dorsalMask = Math.pow(sinT, 2);
    extraDorsal -= gauss(u, 0.64, 0.17) * gauss(cosT, 0, 0.18) * dorsalMask * 0.0052;
    extraDorsal += gauss(u, 0.66, 0.15) * gauss(Math.abs(cosT), 0.42, 0.24) * dorsalMask * 0.004;
    if (includePockets) {
      extraDorsal -= gauss(u, 0.26, 0.075) * gauss(Math.abs(cosT), 0.28, 0.07) * dorsalMask * 0.003;
    }
  } else {
    const ventralMask = Math.pow(-sinT, 1.5);
    extraVentral += gauss(u, 0.69, 0.13) * gauss(Math.abs(cosT), 0.44, 0.24) * ventralMask * 0.0085;
    extraVentral -= gauss(u, 0.69, 0.14) * gauss(cosT, 0, 0.16) * ventralMask * 0.0042;
    if (inflate > 0.002 && u >= 0.1 && u <= 0.36) {
      const env = Math.sin(((u - 0.1) / 0.26) * Math.PI);
      extraVentral += Math.sin(u * Math.PI * 24) * env * ventralMask * 0.0011;
    }
  }

  const upperTrap =
    gauss(u, 0.88, 0.065) *
    gauss(Math.abs(cosT), 0.76, 0.36) *
    (0.35 + 0.65 * Math.max(0, sinT)) *
    0.014;
  const clavPec =
    gauss(u, 0.84, 0.08) *
    gauss(Math.abs(cosT), 0.68, 0.38) *
    Math.max(0, 0.4 - sinT) *
    0.015;
  const latFold =
    gauss(u, 0.74, 0.085) *
    gauss(Math.abs(cosT), 0.82, 0.24) *
    Math.max(0, sinT) *
    0.007;
  extraDorsal += upperTrap + latFold;
  extraVentral += clavPec;

  const xR = prof.halfX + upperTrap * 0.35 + clavPec * 0.25 + latFold * 0.25 + inflate;
  const yR = (sinT >= 0 ? prof.dorsalR + extraDorsal : prof.ventralR + extraVentral) + inflate;

  return [
    center.x + cosT * xR,
    center.y + dorsalAxis.y * sinT * yR,
    center.z + dorsalAxis.z * sinT * yR,
  ];
}

/**
 * Shared neck extrusion point evaluator so `bodyTorso` (`neckRings = 8`),
 * `jerseyShell` (`neckRings = 2`), and `jerseyCollar` trim ring stay locked
 * on the exact same continuous neck profile with zero clipping or drift.
 */
function sampleNeckRingPoint(
  n: number,
  j: number,
  radialSegs: number,
  sliceEnd: number,
  radialOffset: number,
  outPos: THREE.Vector3,
  outDir: THREE.Vector3,
  gender: RiderGender = 'male',
): { thetaHead: number; t: number; cr: number; cg: number; cb: number } {
  const t = n / TOTAL_NECK_RINGS;
  const thetaUniform = (j / radialSegs) * Math.PI * 2;
  const thetaHead = headAngleFromRingIndex(j, radialSegs);
  const thetaTarget = Math.PI * 1.5 + thetaHead;
  const dTheta = Math.atan2(Math.sin(thetaTarget - thetaUniform), Math.cos(thetaTarget - thetaUniform));
  const thetaBlend = thetaUniform + dTheta * smoothstep01(t);

  // Start point: un-inflated top torso ring (u = sliceEnd, typically 0.935)
  const [x0, y0, z0] = evalTorsoNeckRingBase(sliceEnd, thetaUniform, false, 0);
  const c0 = spinePoint(sliceEnd);

  // Target point: exact sculpted head seam ring transformed by Q_HEAD_REST around HEAD_CENTER_REST
  const phiJoin = neckHeadJoinPhi(thetaHead);
  const hv = sampleSculptedHeadVertex(phiJoin, thetaHead, gender);
  const pHeadLocal = new THREE.Vector3(hv.x, hv.y, hv.z).applyQuaternion(Q_HEAD_REST);
  const pEnd = pHeadLocal.clone().add(HEAD_CENTER_REST);

  // Mid-neck athletic column centerline + muscular SCM / trapezius cross-section
  const sAlong = t * 0.058;
  const cMid = NECK_BASE_REST.clone()
    .addScaledVector(E_SUP_REST, sAlong)
    .addScaledVector(E_VENT_REST, t * 0.004);
  const cosB = Math.cos(thetaBlend);
  const sinB = Math.sin(thetaBlend);
  const scmBulge = gauss(Math.abs(cosB), 0.72, 0.25) * Math.max(0, 0.35 - sinB) * 0.003;
  const napeBulge = Math.max(0, sinB) * 0.0035;
  const midRx = 0.049 + (1 - t) * 0.008 + scmBulge;
  const midRy = 0.047 + (1 - t) * 0.007 + napeBulge;
  const pMid = cMid
    .clone()
    .add(new THREE.Vector3(cosB * midRx, 0, 0))
    .addScaledVector(E_VENT_REST, -sinB * midRy);

  // Smooth C1 blend: torso base (t=0) -> muscular neck column (t~0.36) -> head seam (t=1)
  const wBase = Math.pow(1 - t, 2.35);
  const wEnd = Math.pow(t, 1.45);
  const wMid = Math.max(0, 1 - wBase - wEnd);
  const wSum = wBase + wMid + wEnd;

  outPos
    .set(
      (x0 * wBase + pMid.x * wMid + pEnd.x * wEnd) / wSum,
      (y0 * wBase + pMid.y * wMid + pEnd.y * wEnd) / wSum,
      (z0 * wBase + pMid.z * wMid + pEnd.z * wEnd) / wSum,
    );

  // Outward radial unit vector perpendicular to the neck axis for uniform collar/skin offset
  const cRef = c0
    .clone()
    .multiplyScalar(wBase)
    .addScaledVector(cMid, wMid)
    .addScaledVector(HEAD_CENTER_REST, wEnd)
    .multiplyScalar(1 / wSum);
  outDir.subVectors(outPos, cRef);
  outDir.addScaledVector(E_SUP_REST, -outDir.dot(E_SUP_REST));
  if (outDir.lengthSq() < 1e-8) {
    outDir.set(cosB, -sinB * E_VENT_REST.y, -sinB * E_VENT_REST.z);
  }
  outDir.normalize();

  if (radialOffset !== 0) {
    outPos.addScaledVector(outDir, radialOffset);
  }

  return { thetaHead, t, cr: hv.cr, cg: hv.cg, cb: hv.cb };
}

/**
 * Generates a parametrically lofted, smoothly arched pro cyclist torso in `torsoGroup` space,
 * featuring central thoracic spinal groove, scapular/latissimus contours, pectoral shelf,
 * optional waist compression creases & 3-pocket lower-back swell, welded shoulders/arms,
 * welded standing collar / full cervical neck, and sculpted continuous head.
 */
export function buildCurvedTorsoGeometry(options: CurvedTorsoOptions = {}): THREE.BufferGeometry {
  const {
    sliceStart = 0,
    sliceEnd = 1,
    radialInflate = 0,
    closeEnds = true,
    includePockets = false,
    scoopNeckline = false,
    roundTopDome = false,
    includeSleeves = false,
    sleeveEndT = 0.66,
    sleeveRings = 12,
    neckRings = 0,
    includeHead = false,
    includeFullArm = false,
    includePelvisAndLegs = false,
    includeFullLegs = false,
    includeHands = false,
    legEndT = includeFullLegs ? 1.0 : 0.69,
    thighLengthM = DEFAULT_THIGH_LEN_REST,
    shinLengthM = DEFAULT_SHIN_LEN_REST,
    hipBoneIndices = [13, 14],
    gender = 'male',
    colorSample,
    sleeveColorSample,
    legColorSample,
  } = options;
  const radialSegs = 48;

  // Build aligned longitudinal ring schedule when welding continuous armhole sleeves
  type RingDef = { mode: 'fixed'; u: number } | { mode: 'upper'; frac: number };
  const ringDefs: RingDef[] = [];
  let iBot = 0;
  let iTop = 0;
  if (includeSleeves) {
    const lowStart = sliceStart;
    const lowEnd = ARMHOLE_US[0];
    const nLow = Math.max(4, Math.round((lowEnd - lowStart) / 0.036));
    for (let k = 0; k < nLow; k++) {
      ringDefs.push({ mode: 'fixed', u: lowStart + ((lowEnd - lowStart) * k) / nLow });
    }
    iBot = ringDefs.length;
    for (const u of ARMHOLE_US) {
      ringDefs.push({ mode: 'fixed', u });
    }
    iTop = ringDefs.length - 1;
    const highStart = ARMHOLE_US[ARMHOLE_US.length - 1];
    const nHigh = 4;
    for (let k = 1; k <= nHigh; k++) {
      ringDefs.push({ mode: 'upper', frac: k / nHigh });
    }
    void highStart;
  } else {
    const span = Math.max(0.01, sliceEnd - sliceStart);
    const slices = Math.max(8, Math.round(28 * span));
    for (let i = 0; i <= slices; i++) {
      ringDefs.push({ mode: 'upper', frac: i / slices });
    }
  }
  const numRings = ringDefs.length;
  const highBaseU = includeSleeves ? ARMHOLE_US[ARMHOLE_US.length - 1] : sliceStart;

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

  const sampleTorsoRing = (
    u: number,
    theta: number,
    inflateOverride?: number,
  ): [number, number, number] => {
    const inf = inflateOverride ?? radialInflate;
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
    let extraLateral = 0;
    const isGarment = radialInflate > 0.002;
    const absX = Math.abs(cosT);
    if (sinT > 0) {
      const dorsalMask = Math.pow(sinT, 2);
      // Central thoracic spinal groove (u = 0.45..0.84)
      extraDorsal -= gauss(u, 0.64, 0.17) * gauss(cosT, 0, 0.18) * dorsalMask * 0.0052;
      // Subtle twin latissimus/scapular planes flanking the spine
      extraDorsal += gauss(u, 0.66, 0.15) * gauss(absX, 0.42, 0.24) * dorsalMask * 0.004;
      // Outward-biased sculpted 3-pocket pillows + top elastic hem lip (jersey shell only)
      if (includePockets) {
        const pocketVert = gauss(u, 0.255, 0.085);
        const centerPillow = gauss(cosT, 0, 0.17);
        const sidePillow = gauss(absX, 0.54, 0.17);
        const pocketSpan = smoothstep01((0.8 - absX) / 0.08);
        const dividerMask =
          1 - Math.max(gauss(absX, 0.275, 0.052), gauss(absX, 0.78, 0.048));
        const pillowOutward =
          pocketVert * pocketSpan * Math.max(0, centerPillow * 0.92 + sidePillow) * dividerMask * 0.0042;
        const pocketTopHem = gauss(u, 0.368, 0.02) * smoothstep01((0.8 - absX) / 0.12) * 0.0022;
        extraDorsal += (pillowOutward + pocketTopHem) * dorsalMask;
      }
      // Outward-biased lower-back & waist compression creases from riding bend
      if (isGarment && u >= 0.13 && u <= 0.48) {
        const creaseEnv = Math.sin(((u - 0.13) / 0.35) * Math.PI) * dorsalMask;
        const diagWave = Math.sin(u * Math.PI * 26 - absX * 2.4) * 0.5 + 0.5;
        const abovePocketsMask = includePockets ? smoothstep01((u - 0.32) / 0.08) * 0.55 + 0.45 : 1;
        extraDorsal += diagWave * creaseEnv * abovePocketsMask * 0.0022;
      }
      // Subtle radiating tension creases toward rear underarm / posterior deltoid
      if (isGarment && u >= 0.58 && u <= 0.88 && absX > 0.42) {
        const axillaDist = Math.hypot((u - 0.73) * 2.2, (absX - 0.96) * 1.15);
        const axillaAngle = Math.atan2(u - 0.73, 0.98 - absX);
        const fanEnv = gauss(axillaDist, 0.34, 0.22) * smoothstep01((absX - 0.42) / 0.18) * sinT;
        extraDorsal += (Math.sin(axillaAngle * 9.0) * 0.5 + 0.5) * fanEnv * 0.0011;
      }
    } else {
      // Athletic pectoral shelf & subtle sternum midline cleft (CGTrader Slide 12)
      const ventralMask = Math.pow(-sinT, 1.5);
      extraVentral += gauss(u, 0.69, 0.13) * gauss(absX, 0.44, 0.24) * ventralMask * 0.0085;
      extraVentral -= gauss(u, 0.69, 0.14) * gauss(cosT, 0, 0.16) * ventralMask * 0.0042;
      // Outward-biased horizontal/diagonal abdominal compression creases on jersey (u = 0.12..0.44)
      if (isGarment && u >= 0.12 && u <= 0.44) {
        const env = Math.sin(((u - 0.12) / 0.32) * Math.PI);
        const fold = Math.sin(u * Math.PI * 26 + absX * 1.6) * 0.5 + 0.5;
        extraVentral += fold * env * ventralMask * 0.0022;
      }
      // Crisp outward-biased vertical front zipper placket ridge flanking sternum midline
      if (isGarment && includePockets && u >= 0.12 && u <= 0.935) {
        const placketRidge = gauss(absX, 0.062, 0.032) * Math.pow(-sinT, 3) * 0.0018;
        extraVentral += placketRidge;
      }
      // Subtle radiating tension creases toward front underarm / anterior deltoid
      if (isGarment && u >= 0.6 && u <= 0.88 && absX > 0.42) {
        const axillaDist = Math.hypot((u - 0.72) * 2.1, (absX - 0.96) * 1.15);
        const axillaAngle = Math.atan2(u - 0.72, 0.98 - absX);
        const fanEnv = gauss(axillaDist, 0.32, 0.21) * smoothstep01((absX - 0.42) / 0.18) * -sinT;
        extraVentral += (Math.sin(axillaAngle * 8.5 + 0.6) * 0.5 + 0.5) * fanEnv * 0.0011;
      }
    }

    // Outward-biased bottom jersey waist hem cuff micro-ridge & bib side flatlock seam
    if (isGarment && includePockets && u >= 0.12 && u <= 0.156) {
      const hemT = (u - 0.12) / 0.036;
      const hemRidge = Math.sin(hemT * Math.PI) * 0.0012;
      extraDorsal += hemRidge * Math.max(0, sinT);
      extraVentral += hemRidge * Math.max(0, -sinT);
      extraLateral += hemRidge * absX;
    }
    if (isGarment && includePelvisAndLegs && u >= 0 && u <= 0.18) {
      extraLateral += gauss(absX, 0.96, 0.055) * 0.0009;
    }

    // ShoulderDoc superficial muscle contours bridging neck, torso & proximal humerus:
    // Upper trapezius slope (neck base -> acromion), clavicular pec major (anterior axillary fold),
    // and latissimus dorsi / teres major (posterior axillary fold)
    const upperTrap =
      gauss(u, 0.88, 0.065) *
      gauss(absX, 0.76, 0.36) *
      (0.35 + 0.65 * Math.max(0, sinT)) *
      0.014;
    const clavPec =
      gauss(u, 0.84, 0.08) *
      gauss(absX, 0.68, 0.38) *
      Math.max(0, 0.4 - sinT) *
      0.015;
    const latFold =
      gauss(u, 0.74, 0.085) *
      gauss(absX, 0.82, 0.24) *
      Math.max(0, sinT) *
      0.007;
    extraDorsal += upperTrap + latFold;
    extraVentral += clavPec;

    let domeScale = 1;
    if (roundTopDome && u > 0.942) {
      const domeT = Math.max(0, Math.min(1, (u - 0.942) / Math.max(0.01, sliceEnd - 0.942)));
      domeScale = Math.cos(domeT * Math.PI * 0.48);
    }

    // Tuck inferior pubic arch smoothly inside u < 0.12 so deep aero tuck clears the saddle nose
    let pubicTuck = 0;
    if (includePelvisAndLegs && sinT < 0 && u < 0.12) {
      pubicTuck = Math.pow(1 - u / 0.12, 1.5) * Math.pow(-sinT, 1.2) * 0.038;
    }

    const xR =
      (prof.halfX + upperTrap * 0.35 + clavPec * 0.25 + latFold * 0.25 + extraLateral + inf) *
      domeScale;
    const yR =
      ((sinT >= 0 ? prof.dorsalR + extraDorsal : prof.ventralR + extraVentral - pubicTuck) + inf) *
      domeScale;

    return [
      center.x + cosT * xR,
      center.y + dorsalAxis.y * sinT * yR,
      center.z + dorsalAxis.z * sinT * yR,
    ];
  };

  const breathPositions: number[] = [];
  const aeroHunchPositions: number[] = [];
  const uprightExtendPositions: number[] = [];
  const armFlexRPositions: number[] = [];
  const armFlexLPositions: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const vertexU: number[] = [];
  const vertexTheta: number[] = [];
  const enableBreathMorph = sliceEnd > 0.5;

  const pushTorsoSkinWeight = (u: number, cosT: number) => {
    const [w0, w1, w2] = computeSpineSkinWeights(u);
    if (includeSleeves && w2 > 0 && w0 === 0) {
      const absX = Math.abs(cosT);
      if (absX > 0.06) {
        const clavU = gauss(u, 0.81, 0.17);
        const clavLat = smoothstep01((absX - 0.06) / 0.88);
        const clavShare = Math.min(0.54, clavU * clavLat * 0.54);

        const armU = gauss(u, 0.795, 0.105);
        const armLat = smoothstep01((absX - 0.55) / 0.4);
        const armShare = Math.min(0.16, armU * armLat * 0.16);

        if (clavShare + armShare > 0.001) {
          const clavBone = cosT >= 0 ? 5 : 3; // L = 5, R = 3
          const armBone = cosT >= 0 ? 6 : 4; // L = 6, R = 4
          const wClav = w2 * clavShare;
          const wArm = w2 * armShare;
          const wThor = w2 - wClav - wArm;
          if (w1 > 0) {
            skinIndices.push(1, 2, clavBone, armBone);
            skinWeights.push(w1, wThor, wClav, wArm);
          } else {
            skinIndices.push(2, clavBone, armBone, 0);
            skinWeights.push(wThor, wClav, wArm, 0);
          }
          return;
        }
      }
    }
    skinIndices.push(0, 1, 2, 0);
    skinWeights.push(w0, w1, w2, 0);
  };

  const pushTorsoVertex = (u: number, theta: number, f: number, useUVDisk: boolean = false) => {
    const [vx, vy, vz] = sampleTorsoRing(u, theta);
    const [cr, cg, cb] = sampleColor(u, theta);
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    positions.push(vx, vy, vz);
    vertexU.push(u);
    vertexTheta.push(theta);
    uvs.push(
      useUVDisk ? 0.5 + cosT * 0.5 : theta / (Math.PI * 2),
      useUVDisk ? 0.5 + sinT * 0.5 : f,
    );
    colors.push(cr, cg, cb);
    pushTorsoSkinWeight(u, cosT);

    if (enableBreathMorph) {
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
      const rimFade = u > 0.89 ? Math.max(0, 1 - (u - 0.89) / 0.07) : 1;
      const upperEnv = gauss(u, 0.72, 0.22);
      const trapEnv = gauss(u, 0.91, 0.12) * rimFade;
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
      const relaxTrap = gauss(u, 0.92, 0.1) * rimFade;
      const dorsalStraight = sinT > 0 ? (-0.014 * extEnv - 0.006 * relaxTrap) * sinT : 0;
      const chestOpen = sinT < 0 ? 0.008 * extEnv * -sinT : 0;
      const upDR = dorsalStraight + chestOpen;
      uprightExtendPositions.push(
        vx,
        vy + dorsalAxis.y * upDR,
        vz + dorsalAxis.z * upDR,
      );

      if (includeSleeves) {
        armFlexRPositions.push(vx, vy, vz);
        armFlexLPositions.push(vx, vy, vz);
      }
    }
  };

  for (let i = 0; i < numRings; i++) {
    const def = ringDefs[i];
    const f = i / Math.max(1, numRings - 1);
    for (let j = 0; j <= radialSegs; j++) {
      const theta = (j / radialSegs) * Math.PI * 2;
      const topU = scoopNeckline ? evaluateTorsoNecklineU(theta) : sliceEnd;
      const u = def.mode === 'fixed' ? def.u : highBaseU + (topU - highBaseU) * def.frac;
      pushTorsoVertex(u, theta, f, false);
    }
  }

  const ringStride = radialSegs + 1;
  for (let i = 0; i < numRings - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      if (includeSleeves && i >= iBot && i < iTop) {
        const isLeftHole = j >= 45 || j < 3;
        const isRightHole = j >= 21 && j < 27;
        if (isLeftHole || isRightHole) continue;
      }
      const a = i * ringStride + j;
      const b = a + 1;
      const c = a + ringStride;
      const d = c + 1;
      // Outward CCW winding: (b - a) x (c - a) = dorsalAxis x tangent = +X
      indices.push(a, b, c, b, d, c);
    }
  }

  // Extrude continuous neck column (`neckRings = 2` standing collar on jersey, `8` full neck on body)
  // and optionally continue seamlessly into the sculpted 40-ring athlete head + crown pole.
  const hasNeck = neckRings > 0 && !scoopNeckline;
  const hasHead = includeHead && hasNeck && neckRings >= TOTAL_NECK_RINGS;
  if (hasNeck) {
    const nRings = Math.min(TOTAL_NECK_RINGS, Math.max(1, neckRings));
    const topTorsoRingIdx = numRings - 1;
    const neckOutPos = new THREE.Vector3();
    const neckOutDir = new THREE.Vector3();
    const ring0NeckStart = topTorsoRingIdx * ringStride;

    const prevRingVerts: number[] = [];
    for (let j = 0; j <= radialSegs; j++) {
      prevRingVerts.push(ring0NeckStart + j);
    }

    let lastRingVerts = prevRingVerts;
    for (let n = 1; n <= nRings; n++) {
      const curRingVerts: number[] = [];
      const neckSkinInset =
        radialInflate > 0
          ? 0
          : n <= 2
            ? -0.0012
            : n === 3
              ? -0.0006
              : 0;
      const radOff = radialInflate + neckSkinInset;

      // Exact shared weights between bodyTorso (13-bone) and jerseyShell (8-bone) on n = 1..2
      let wT = 0;
      let wN = 0;
      let wH = 0;
      if (n === 1) {
        wT = 0.65;
        wN = 0.35;
      } else if (n === 2) {
        wT = 0.25;
        wN = 0.75;
      } else if (n === 3) {
        wT = 0.1;
        wN = 0.9;
      } else if (n === 4) {
        wT = 0.0;
        wN = 1.0;
      } else if (n === 5) {
        wN = 0.9;
        wH = 0.1;
      } else if (n === 6) {
        wN = 0.68;
        wH = 0.32;
      } else if (n === 7) {
        wN = 0.38;
        wH = 0.62;
      } else {
        wN = 0.12;
        wH = 0.88;
      }

      const morphDecay = n === 1 ? 0.5 : 0.0;

      for (let j = 0; j <= radialSegs; j++) {
        const jWrap = j === radialSegs ? 0 : j;
        const { t, cr: hcr, cg: hcg, cb: hcb } = sampleNeckRingPoint(
          n,
          jWrap,
          radialSegs,
          sliceEnd,
          radOff,
          neckOutPos,
          neckOutDir,
          gender,
        );

        const newIdx = positions.length / 3;
        curRingVerts.push(newIdx);
        positions.push(neckOutPos.x, neckOutPos.y, neckOutPos.z);
        uvs.push(j / radialSegs, 1 + t * 0.25);

        if (radialInflate > 0 && colorSample) {
          const thetaU = (jWrap / radialSegs) * Math.PI * 2;
          const [jcr, jcg, jcb] = colorSample(0.5, thetaU);
          // Solid primary kit standing collar (slightly darker inner-rim AO at top)
          const collarShade = n === nRings ? 0.94 : 0.98;
          colors.push(jcr * collarShade, jcg * collarShade, jcb * collarShade);
        } else {
          // Subtle SCM/submental shading blending cleanly into head vertex colors by n = 8
          const headColorMix = smoothstep01((n - 4) / 4);
          const neckBaseShade = 0.96 - (1 - t) * 0.05;
          colors.push(
            neckBaseShade + (hcr - neckBaseShade) * headColorMix,
            neckBaseShade * 0.99 + (hcg - neckBaseShade * 0.99) * headColorMix,
            neckBaseShade * 0.97 + (hcb - neckBaseShade * 0.97) * headColorMix,
          );
        }

        if (wH > 0) {
          skinIndices.push(7, 8, 0, 0);
          skinWeights.push(wN, wH, 0, 0);
        } else {
          skinIndices.push(2, 7, 0, 0);
          skinWeights.push(wT, wN, 0, 0);
        }

        if (enableBreathMorph) {
          const baseIdx = ring0NeckStart + j;
          const bi = baseIdx * 3;
          const dbx = breathPositions[bi] - positions[bi];
          const dby = breathPositions[bi + 1] - positions[bi + 1];
          const dbz = breathPositions[bi + 2] - positions[bi + 2];
          const dax = aeroHunchPositions[bi] - positions[bi];
          const day = aeroHunchPositions[bi + 1] - positions[bi + 1];
          const daz = aeroHunchPositions[bi + 2] - positions[bi + 2];
          const dux = uprightExtendPositions[bi] - positions[bi];
          const duy = uprightExtendPositions[bi + 1] - positions[bi + 1];
          const duz = uprightExtendPositions[bi + 2] - positions[bi + 2];
          breathPositions.push(
            neckOutPos.x + dbx * morphDecay,
            neckOutPos.y + dby * morphDecay,
            neckOutPos.z + dbz * morphDecay,
          );
          aeroHunchPositions.push(
            neckOutPos.x + dax * morphDecay,
            neckOutPos.y + day * morphDecay,
            neckOutPos.z + daz * morphDecay,
          );
          uprightExtendPositions.push(
            neckOutPos.x + dux * morphDecay,
            neckOutPos.y + duy * morphDecay,
            neckOutPos.z + duz * morphDecay,
          );
          if (includeSleeves) {
            armFlexRPositions.push(neckOutPos.x, neckOutPos.y, neckOutPos.z);
            armFlexLPositions.push(neckOutPos.x, neckOutPos.y, neckOutPos.z);
          }
        }
      }

      for (let j = 0; j < radialSegs; j++) {
        const a = lastRingVerts[j];
        const b = lastRingVerts[j + 1];
        const c = curRingVerts[j];
        const d = curRingVerts[j + 1];
        // Matches torso outward CCW winding: (+X) x (+E_SUP) = +outward
        indices.push(a, b, c, b, d, c);
      }
      lastRingVerts = curRingVerts;
    }

    // Welded 40-ring sculpted athlete head + crown pole cap (100% headBone after h = 2)
    if (hasHead) {
      const headLatSegs = 40;
      const pTmp = new THREE.Vector3();
      for (let h = 1; h < headLatSegs; h++) {
        const hf = h / headLatSegs; // 0 = neck join ring, 1 = crown pole
        const curRingVerts: number[] = [];
        const wN = h === 1 ? 0.05 : 0.0;
        const wH = 1 - wN;

        for (let j = 0; j <= radialSegs; j++) {
          const jWrap = j === radialSegs ? 0 : j;
          const thetaHead = headAngleFromRingIndex(jWrap, radialSegs);
          const phiJoin = neckHeadJoinPhi(thetaHead);
          const phi = phiJoin * (1 - hf);
          const hv = sampleSculptedHeadVertex(phi, thetaHead, gender);
          pTmp.set(hv.x, hv.y, hv.z).applyQuaternion(Q_HEAD_REST).add(HEAD_CENTER_REST);

          const newIdx = positions.length / 3;
          curRingVerts.push(newIdx);
          positions.push(pTmp.x, pTmp.y, pTmp.z);
          uvs.push(j / radialSegs, 1.25 + hf * 0.75);
          colors.push(hv.cr, hv.cg, hv.cb);
          if (wN > 0) {
            skinIndices.push(7, 8, 0, 0);
            skinWeights.push(wN, wH, 0, 0);
          } else {
            skinIndices.push(8, 0, 0, 0);
            skinWeights.push(1, 0, 0, 0);
          }
          if (enableBreathMorph) {
            breathPositions.push(pTmp.x, pTmp.y, pTmp.z);
            aeroHunchPositions.push(pTmp.x, pTmp.y, pTmp.z);
            uprightExtendPositions.push(pTmp.x, pTmp.y, pTmp.z);
            if (includeSleeves) {
              armFlexRPositions.push(pTmp.x, pTmp.y, pTmp.z);
              armFlexLPositions.push(pTmp.x, pTmp.y, pTmp.z);
            }
          }
        }

        for (let j = 0; j < radialSegs; j++) {
          const a = lastRingVerts[j];
          const b = lastRingVerts[j + 1];
          const c = curRingVerts[j];
          const d = curRingVerts[j + 1];
          indices.push(a, b, c, b, d, c);
        }
        lastRingVerts = curRingVerts;
      }

      // Crown pole vertex (phi = 0, outward normal +E_SUP_REST)
      const crownSample = sampleSculptedHeadVertex(0, 0, gender);
      const crownPos = new THREE.Vector3(crownSample.x, crownSample.y, crownSample.z)
        .applyQuaternion(Q_HEAD_REST)
        .add(HEAD_CENTER_REST);
      const crownIdx = positions.length / 3;
      positions.push(crownPos.x, crownPos.y, crownPos.z);
      uvs.push(0.5, 2.0);
      colors.push(crownSample.cr, crownSample.cg, crownSample.cb);
      skinIndices.push(8, 0, 0, 0);
      skinWeights.push(1, 0, 0, 0);
      if (enableBreathMorph) {
        breathPositions.push(crownPos.x, crownPos.y, crownPos.z);
        aeroHunchPositions.push(crownPos.x, crownPos.y, crownPos.z);
        uprightExtendPositions.push(crownPos.x, crownPos.y, crownPos.z);
        if (includeSleeves) {
          armFlexRPositions.push(crownPos.x, crownPos.y, crownPos.z);
          armFlexLPositions.push(crownPos.x, crownPos.y, crownPos.z);
        }
      }
      for (let j = 0; j < radialSegs; j++) {
        indices.push(crownIdx, lastRingVerts[j], lastRingVerts[j + 1]);
      }
    }
  }

  // Extrude continuous, twist-free, muscle-sculpted shoulders & mid-bicep sleeves
  // (plus seamless elbow, forearm & wrist cap when `includeFullArm` is enabled)
  if (includeSleeves) {
    const vIdx = (i: number, j: number) => i * ringStride + (j % radialSegs);
    const totalRings = 12;
    const sRings = Math.min(totalRings, Math.max(1, sleeveRings));
    const sleeveLen = sleeveEndT * UPPER_ARM_LEN_REST;
    const p0v = new THREE.Vector3();
    const p1v = new THREE.Vector3();
    const p2v = new THREE.Vector3();
    const dp01 = new THREE.Vector3();
    const dp12 = new THREE.Vector3();
    const bezTan = new THREE.Vector3();
    const frameU = new THREE.Vector3();
    const frameV = new THREE.Vector3();
    const holeCenter = new THREE.Vector3();
    const bezPt = new THREE.Vector3();
    const radDir = new THREE.Vector3();

    for (const side of [1, -1] as const) {
      const loopIndices: number[] = [];
      if (side === 1) {
        // Left (+X, j=0) 24-vertex CCW boundary loop (6 radial segs x 6 ring segs)
        for (const j of [0, 1, 2, 3]) loopIndices.push(vIdx(iTop, j));
        for (let i = iTop - 1; i >= iBot; i--) loopIndices.push(vIdx(i, 3));
        for (const j of [2, 1, 0, 47, 46, 45]) loopIndices.push(vIdx(iBot, j));
        for (let i = iBot + 1; i <= iTop; i++) loopIndices.push(vIdx(i, 45));
        for (const j of [46, 47]) loopIndices.push(vIdx(iTop, j));
      } else {
        // Right (-X, j=24) 24-vertex CCW boundary loop (6 radial segs x 6 ring segs)
        for (const j of [24, 25, 26, 27]) loopIndices.push(vIdx(iTop, j));
        for (let i = iTop - 1; i >= iBot; i--) loopIndices.push(vIdx(i, 27));
        for (const j of [26, 25, 24, 23, 22, 21]) loopIndices.push(vIdx(iBot, j));
        for (let i = iBot + 1; i <= iTop; i++) loopIndices.push(vIdx(i, 21));
        for (const j of [22, 23]) loopIndices.push(vIdx(iTop, j));
      }

      const clavBone = side === -1 ? 3 : 5;
      const armBone = side === -1 ? 4 : 6;
      const elbowBone = side === -1 ? 9 : 10;
      const wristBone = side === -1 ? 11 : 12;
      const loopLen = loopIndices.length; // 24
      // Shared un-inflated centerline so bodyTorso & jerseyShell share the exact same Bezier spine
      holeCenter.set(0, 0, 0);
      const ring0Pos: THREE.Vector3[] = [];
      const ring0Weights: Array<[number, number, number]> = [];
      const ring0BreathDelta: Array<[number, number, number]> = [];
      const ring0AeroDelta: Array<[number, number, number]> = [];
      const ring0UpDelta: Array<[number, number, number]> = [];
      for (let k = 0; k < loopLen; k++) {
        const lIdx = loopIndices[k];
        const vi = lIdx * 3;
        const p = new THREE.Vector3(positions[vi], positions[vi + 1], positions[vi + 2]);
        ring0Pos.push(p);
        const [bx, by, bz] = sampleTorsoRing(vertexU[lIdx], vertexTheta[lIdx], 0);
        holeCenter.x += bx;
        holeCenter.y += by;
        holeCenter.z += bz;

        const wo = lIdx * 4;
        if (skinIndices[wo] === 2 && skinIndices[wo + 1] === clavBone) {
          ring0Weights.push([skinWeights[wo], skinWeights[wo + 1], skinWeights[wo + 2]]);
        } else {
          ring0Weights.push([1, 0, 0]);
        }

        if (enableBreathMorph) {
          ring0BreathDelta.push([
            breathPositions[vi] - positions[vi],
            breathPositions[vi + 1] - positions[vi + 1],
            breathPositions[vi + 2] - positions[vi + 2],
          ]);
          ring0AeroDelta.push([
            aeroHunchPositions[vi] - positions[vi],
            aeroHunchPositions[vi + 1] - positions[vi + 1],
            aeroHunchPositions[vi + 2] - positions[vi + 2],
          ]);
          ring0UpDelta.push([
            uprightExtendPositions[vi] - positions[vi],
            uprightExtendPositions[vi + 1] - positions[vi + 1],
            uprightExtendPositions[vi + 2] - positions[vi + 2],
          ]);
        }
      }
      holeCenter.multiplyScalar(1 / loopLen);
      const ring0Offsets = ring0Pos.map((p) => p.clone().sub(holeCenter));

      const armDir = getRestArmDir(side);
      // Monotonic loop angles in the planar torso armhole frame (E_SUP_REST, E_VENT_REST)
      const loopAngles = ring0Offsets.map((d) =>
        Math.atan2(d.dot(E_VENT_REST), d.dot(E_SUP_REST)),
      );

      // Clean low-curvature A-pose Bezier spine from shared baseHoleCenter through GH -> cuff
      const gh = getRestGlenohumeral(side);
      p0v.copy(holeCenter);
      p1v.copy(gh).addScaledVector(armDir, 0.055);
      p2v.copy(gh).addScaledVector(armDir, sleeveLen);
      dp01.subVectors(p1v, p0v);
      dp12.subVectors(p2v, p1v);

      const allRings: number[][] = [loopIndices];
      const skinInset = radialInflate > 0 ? 0 : -0.002;

      for (let r = 1; r <= sRings; r++) {
        const t = r / totalRings;
        const omt = 1 - t;
        bezPt
          .set(0, 0, 0)
          .addScaledVector(p0v, omt * omt)
          .addScaledVector(p1v, 2 * omt * t)
          .addScaledVector(p2v, t * t);

        // Smooth orthonormal cross-section frame locked to exact Bezier curve tangent
        bezTan
          .set(0, 0, 0)
          .addScaledVector(dp01, 2 * omt)
          .addScaledVector(dp12, 2 * t)
          .normalize();
        frameV.copy(E_VENT_REST).addScaledVector(bezTan, -E_VENT_REST.dot(bezTan)).normalize();
        frameU.crossVectors(frameV, bezTan).normalize();
        if (frameU.dot(E_SUP_REST) < 0) frameU.negate();

        const blendShape = smoothstep01(t / 0.48);
        const bridgeAlpha = smoothstep01(r / 6);
        const bridgeEnv = Math.exp(-Math.pow(t / 0.25, 2));
        const curRing: number[] = [];

        for (let k = 0; k < loopLen; k++) {
          const ang = loopAngles[k];
          radDir
            .copy(frameU)
            .multiplyScalar(Math.cos(ang))
            .addScaledVector(frameV, Math.sin(ang))
            .normalize();
          const ant = Math.max(0, Math.sin(ang));
          const post = Math.max(0, -Math.sin(ang));
          const lat = Math.max(0, Math.cos(ang));
          const armpit = Math.max(0, -Math.cos(ang));

          // Athletic sleeve + anatomical connecting bridge web (pec-deltoid, lat-teres, gusset)
          const baseR = 0.0485 - 0.0105 * t;
          const deltoidCap = gauss(t, 0.24, 0.22) * (0.35 + 0.65 * lat) * 0.0065;
          const bicepPeak = gauss(t, 0.78, 0.22) * Math.pow(ant, 1.3) * 0.0042;
          const tricepHorseshoe = gauss(t, 0.8, 0.24) * Math.pow(post, 1.4) * 0.0058;
          const bridgeCover =
            bridgeEnv *
            (Math.pow(ant, 1.1) * 0.0085 +
              Math.pow(post, 1.1) * 0.0085 +
              Math.pow(lat, 1.1) * 0.006 +
              Math.pow(armpit, 1.2) * 0.0045);
          // Outward-biased underarm tension folds, shoulder-seam clearance & sleeve hem cuff micro-ridge on jersey
          let sleeveClothRelief = 0;
          if (radialInflate > 0.002) {
            // Extra clearance cushion over the steep armhole/posterior deltoid turn so skin never slivers through
            sleeveClothRelief += Math.exp(-Math.pow(t / 0.3, 2)) * 0.0026;
            if (t >= 0.04 && t <= 0.56) {
              const pitCreaseEnv =
                Math.sin(((t - 0.04) / 0.52) * Math.PI) * (armpit * 0.85 + Math.max(ant, post) * 0.45);
              sleeveClothRelief += (Math.sin(t * 28 + ang * 2.5) * 0.5 + 0.5) * pitCreaseEnv * 0.0014;
            }
            if (r >= sRings - 1) {
              sleeveClothRelief += r === sRings ? 0.0013 : 0.0007;
            }
          }
          const sleeveR =
            Math.max(0.035, baseR + deltoidCap + bicepPeak + tricepHorseshoe + bridgeCover) +
            radialInflate +
            sleeveClothRelief +
            skinInset;

          // Dip-free blend from exact armhole offset along the smooth Bezier tangent frame
          const d0 = ring0Offsets[k];
          const vx = bezPt.x + d0.x + (radDir.x * sleeveR - d0.x) * blendShape;
          const vy = bezPt.y + d0.y + (radDir.y * sleeveR - d0.y) * blendShape;
          const vz = bezPt.z + d0.z + (radDir.z * sleeveR - d0.z) * blendShape;

          const newIdx = positions.length / 3;
          curRing.push(newIdx);
          positions.push(vx, vy, vz);
          uvs.push(k / loopLen, t);

          if (sleeveColorSample) {
            const [cr, cg, cb] = sleeveColorSample(side, t, ant, post, lat, armpit);
            let clothAO = 1;
            if (radialInflate > 0.002) {
              // Subtle underarm tension crease AO + sleeve hem cuff seam darkening
              if (t >= 0.04 && t <= 0.56) {
                const pitCreaseEnv =
                  Math.sin(((t - 0.04) / 0.52) * Math.PI) * (armpit * 0.8 + Math.max(ant, post) * 0.35);
                const wave = Math.sin(t * 28 + ang * 2.5);
                clothAO -= Math.max(0, -wave) * pitCreaseEnv * 0.065;
              }
              if (r === sRings - 1) clothAO -= 0.055;
            }
            colors.push(cr * clothAO, cg * clothAO, cb * clothAO);
          } else {
            const deltoidShade = gauss(t, 0.28, 0.2) * (0.4 + 0.6 * lat) * 0.04;
            const tricepShade = gauss(t, 0.8, 0.22) * post * 0.04;
            const pitAO = gauss(t, 0.14, 0.2) * armpit * 0.08;
            const s = Math.max(0.84, Math.min(1.06, 1 + deltoidShade + tricepShade - pitAO));
            colors.push(s, s * 0.99, s * 0.97);
          }

          // Exact C1 skin weights interpolated continuously from welded ring0 vertex
          const [wT0, wC0, wA0] = ring0Weights[k];
          const wT = wT0 * (1 - bridgeAlpha);
          const wC = wC0 * (1 - bridgeAlpha);
          const wA = wA0 * (1 - bridgeAlpha) + bridgeAlpha;
          skinIndices.push(2, clavBone, armBone, 0);
          skinWeights.push(wT, wC, wA, 0);

          if (enableBreathMorph) {
            // Exact C1 morph propagation across r=1..6 (eliminates 8 mm armhole seam cliff)
            const morphDecay = 1 - bridgeAlpha;
            const [dbx, dby, dbz] = ring0BreathDelta[k];
            const [dax, day, daz] = ring0AeroDelta[k];
            const [dux, duy, duz] = ring0UpDelta[k];
            breathPositions.push(
              vx + dbx * morphDecay,
              vy + dby * morphDecay,
              vz + dbz * morphDecay,
            );
            aeroHunchPositions.push(
              vx + dax * morphDecay,
              vy + day * morphDecay,
              vz + daz * morphDecay,
            );
            uprightExtendPositions.push(
              vx + dux * morphDecay,
              vy + duy * morphDecay,
              vz + duz * morphDecay,
            );

            // Independent deltoid/biceps/triceps flex morph deltas (target 3 = R, target 4 = L)
            const env = Math.sin(Math.min(1, t) * Math.PI * 0.88);
            const drFlex =
              (gauss(t, 0.3, 0.2) * (0.5 + 0.5 * lat) * 0.005 +
                gauss(t, 0.78, 0.25) * (0.35 + 0.65 * Math.pow(ant, 1.2)) * 0.0065 +
                gauss(t, 0.8, 0.25) * (0.35 + 0.65 * Math.pow(post, 1.2)) * 0.007) *
              env;
            const fx = vx + radDir.x * drFlex - armDir.x * 0.006 * env;
            const fy = vy + radDir.y * drFlex - armDir.y * 0.006 * env;
            const fz = vz + radDir.z * drFlex - armDir.z * 0.006 * env;

            if (side === -1) {
              armFlexRPositions.push(fx, fy, fz);
              armFlexLPositions.push(vx, vy, vz);
            } else {
              armFlexRPositions.push(vx, vy, vz);
              armFlexLPositions.push(fx, fy, fz);
            }
          }
        }
        allRings.push(curRing);
      }

      for (let r = 0; r < sRings; r++) {
        const ringA = allRings[r];
        const ringB = allRings[r + 1];
        for (let k = 0; k < loopLen; k++) {
          const kn = (k + 1) % loopLen;
          const q0 = ringA[k];
          const q1 = ringA[kn];
          const q2 = ringB[k];
          const q3 = ringB[kn];
          // Proven 100% outward CCW on all 4 walls of BOTH Left & Right sleeves
          indices.push(q0, q2, q1, q1, q2, q3);
        }
      }
      // Continue seamless distal upper arm (r = 13..18), sculpted forearm (r = 19..28), & closed wrist cap
      if (includeFullArm && sRings === totalRings) {
        const elbowCenter = gh.clone().addScaledVector(armDir, UPPER_ARM_LEN_REST);
        const forearmFrameV = E_VENT_REST.clone().addScaledVector(armDir, -E_VENT_REST.dot(armDir)).normalize();
        const forearmFrameU = new THREE.Vector3().crossVectors(forearmFrameV, armDir).normalize();
        if (forearmFrameU.dot(E_SUP_REST) < 0) forearmFrameU.negate();

        // 1. Distal upper arm r = 13..18 (fades skinInset -0.002 -> 0 and blends upperArm -> elbow)
        const distalRings = 6;
        for (let dr = 1; dr <= distalRings; dr++) {
          const fU = dr / distalRings; // 0..1 from cuff (0.66) to elbow (1.00)
          const uFrac = sleeveEndT + (1 - sleeveEndT) * fU;
          bezPt.copy(gh).addScaledVector(armDir, uFrac * UPPER_ARM_LEN_REST);
          const inset = -0.002 * (1 - smoothstep01(fU));
          const elbowW = dr <= 3 ? 0 : dr === 4 ? 0.25 : dr === 5 ? 0.55 : 0.85;
          const armW = 1 - elbowW;
          const prevRing = allRings[allRings.length - 1];
          const curRing: number[] = [];

          for (let k = 0; k < loopLen; k++) {
            const ang = loopAngles[k];
            radDir
              .copy(forearmFrameU)
              .multiplyScalar(Math.cos(ang))
              .addScaledVector(forearmFrameV, Math.sin(ang))
              .normalize();
            const ant = Math.max(0, Math.sin(ang));
            const post = Math.max(0, -Math.sin(ang));
            const lat = Math.max(0, Math.cos(ang));

            const baseR = 0.038 - 0.005 * fU;
            const bicepFade = Math.exp(-1) * (1 - fU) * Math.pow(ant, 1.3) * 0.0042;
            const tricepFade = Math.exp(-0.69) * (1 - fU) * Math.pow(post, 1.4) * 0.0058;
            const olecranon = gauss(fU, 1.0, 0.25) * Math.pow(post, 1.6) * 0.0024;
            const r = Math.max(0.03, baseR + bicepFade + tricepFade + olecranon) + inset;

            const vx = bezPt.x + radDir.x * r;
            const vy = bezPt.y + radDir.y * r;
            const vz = bezPt.z + radDir.z * r;
            const newIdx = positions.length / 3;
            curRing.push(newIdx);
            positions.push(vx, vy, vz);
            uvs.push(k / loopLen, 1 + fU * 0.4);

            const shade = Math.max(0.86, Math.min(1.05, 1 + (lat * 0.03) - gauss(fU, 0.92, 0.2) * ant * 0.04));
            colors.push(shade, shade * 0.99, shade * 0.97);

            if (elbowW > 0) {
              skinIndices.push(armBone, elbowBone, 0, 0);
              skinWeights.push(armW, elbowW, 0, 0);
            } else {
              skinIndices.push(armBone, 0, 0, 0);
              skinWeights.push(1, 0, 0, 0);
            }

            if (enableBreathMorph) {
              breathPositions.push(vx, vy, vz);
              aeroHunchPositions.push(vx, vy, vz);
              uprightExtendPositions.push(vx, vy, vz);

              const flexAmp = (1 - fU * 0.7) * 0.003 * (0.4 + 0.6 * Math.max(ant, post));
              const fx = vx + radDir.x * flexAmp;
              const fy = vy + radDir.y * flexAmp;
              const fz = vz + radDir.z * flexAmp;
              if (side === -1) {
                armFlexRPositions.push(fx, fy, fz);
                armFlexLPositions.push(vx, vy, vz);
              } else {
                armFlexRPositions.push(vx, vy, vz);
                armFlexLPositions.push(fx, fy, fz);
              }
            }
          }

          for (let k = 0; k < loopLen; k++) {
            const kn = (k + 1) % loopLen;
            const q0 = prevRing[k];
            const q1 = prevRing[kn];
            const q2 = curRing[k];
            const q3 = curRing[kn];
            indices.push(q0, q2, q1, q1, q2, q3);
          }
          allRings.push(curRing);
        }

        // 2. Sculpted forearm r = 19..28 (brachioradialis ridge, wrist flatten, flex morph, elbow -> wrist blend)
        const forearmRings = 10;
        for (let fr = 1; fr <= forearmRings; fr++) {
          const f = fr / forearmRings; // 0.1..1.0
          bezPt.copy(elbowCenter).addScaledVector(armDir, f * FOREARM_LEN_REST);
          const wristW = fr === forearmRings ? 1.0 : fr === forearmRings - 1 ? 0.55 : 0.0;
          const elbowW = 1 - wristW;
          const prevRing = allRings[allRings.length - 1];
          const curRing: number[] = [];

          for (let k = 0; k < loopLen; k++) {
            const ang = loopAngles[k];
            const cosA = Math.cos(ang);
            const sinA = Math.sin(ang);
            const baseR = 0.033 * (1 - f * 0.31) + gauss(f, 0.26, 0.18) * 0.0052;
            const uScale = baseR * (0.96 + f * 0.1);
            const vScale = baseR * (1 - f * 0.22);

            const dx = forearmFrameU.x * (cosA * uScale) + forearmFrameV.x * (sinA * vScale);
            const dy = forearmFrameU.y * (cosA * uScale) + forearmFrameV.y * (sinA * vScale);
            const dz = forearmFrameU.z * (cosA * uScale) + forearmFrameV.z * (sinA * vScale);
            const vx = bezPt.x + dx;
            const vy = bezPt.y + dy;
            const vz = bezPt.z + dz;

            const newIdx = positions.length / 3;
            curRing.push(newIdx);
            positions.push(vx, vy, vz);
            uvs.push(k / loopLen, 1.4 + f * 0.8);

            const ridge = gauss(f, 0.28, 0.18) * Math.abs(cosA) * 0.048;
            const groove = gauss(f, 0.46, 0.24) * gauss(sinA, 0.15, 0.16) * 0.08;
            const s = Math.max(0.85, Math.min(1.06, 1 + ridge - groove));
            colors.push(s, s * 0.99, s * 0.96);

            if (wristW > 0) {
              skinIndices.push(elbowBone, wristBone, 0, 0);
              skinWeights.push(elbowW, wristW, 0, 0);
            } else {
              skinIndices.push(elbowBone, 0, 0, 0);
              skinWeights.push(1, 0, 0, 0);
            }

            if (enableBreathMorph) {
              breathPositions.push(vx, vy, vz);
              aeroHunchPositions.push(vx, vy, vz);
              uprightExtendPositions.push(vx, vy, vz);

              const fEnv = Math.sin(f * Math.PI);
              const dFlex = gauss(f, 0.26, 0.17) * (0.65 + 0.35 * Math.abs(cosA)) * 0.0055 * fEnv;
              const rLen = Math.hypot(dx, dy, dz) || 1;
              const fx = vx + (dx / rLen) * dFlex;
              const fy = vy + (dy / rLen) * dFlex;
              const fz = vz + (dz / rLen) * dFlex;
              if (side === -1) {
                armFlexRPositions.push(fx, fy, fz);
                armFlexLPositions.push(vx, vy, vz);
              } else {
                armFlexRPositions.push(vx, vy, vz);
                armFlexLPositions.push(fx, fy, fz);
              }
            }
          }

          for (let k = 0; k < loopLen; k++) {
            const kn = (k + 1) % loopLen;
            const q0 = prevRing[k];
            const q1 = prevRing[kn];
            const q2 = curRing[k];
            const q3 = curRing[kn];
            indices.push(q0, q2, q1, q1, q2, q3);
          }
          allRings.push(curRing);
        }

        // 3. Closed outward 24-triangle wrist cap (100% wristBone)
        const wristCenter = elbowCenter.clone().addScaledVector(armDir, FOREARM_LEN_REST);
        const capIdx = positions.length / 3;
        positions.push(wristCenter.x, wristCenter.y, wristCenter.z);
        uvs.push(0.5, 2.2);
        colors.push(0.95, 0.94, 0.92);
        skinIndices.push(wristBone, 0, 0, 0);
        skinWeights.push(1, 0, 0, 0);
        if (enableBreathMorph) {
          breathPositions.push(wristCenter.x, wristCenter.y, wristCenter.z);
          aeroHunchPositions.push(wristCenter.x, wristCenter.y, wristCenter.z);
          uprightExtendPositions.push(wristCenter.x, wristCenter.y, wristCenter.z);
          armFlexRPositions.push(wristCenter.x, wristCenter.y, wristCenter.z);
          armFlexLPositions.push(wristCenter.x, wristCenter.y, wristCenter.z);
        }
        const wristRing = allRings[allRings.length - 1];
        for (let k = 0; k < loopLen; k++) {
          const kn = (k + 1) % loopLen;
          indices.push(capIdx, wristRing[k], wristRing[kn]);
        }
      }
    }
  }

  // Append merged sculpted bare hands (100% HandR=19 / HandL=20) at wristRest
  if (includeHands && includeSleeves && includeFullArm) {
    for (const side of [1, -1] as const) {
      const handBoneIdx = side === -1 ? 19 : 20;
      const armDir = getRestArmDir(side);
      const wristRest = getRestGlenohumeral(side).addScaledVector(
        armDir,
        UPPER_ARM_LEN_REST + FOREARM_LEN_REST,
      );
      const handGeo = buildBareHandBufferGeometry(side);
      const hPos = handGeo.attributes.position as THREE.BufferAttribute;
      const hUv = handGeo.attributes.uv as THREE.BufferAttribute;
      const hCol = handGeo.attributes.color as THREE.BufferAttribute;
      const hIdx = handGeo.getIndex()!;
      const base = positions.length / 3;
      for (let i = 0; i < hPos.count; i++) {
        const vx = hPos.getX(i) + wristRest.x;
        const vy = hPos.getY(i) + wristRest.y;
        const vz = hPos.getZ(i) + wristRest.z;
        positions.push(vx, vy, vz);
        uvs.push(hUv.getX(i), hUv.getY(i));
        colors.push(hCol.getX(i), hCol.getY(i), hCol.getZ(i));
        skinIndices.push(handBoneIdx, 0, 0, 0);
        skinWeights.push(1, 0, 0, 0);
        if (enableBreathMorph) {
          breathPositions.push(vx, vy, vz);
          aeroHunchPositions.push(vx, vy, vz);
          uprightExtendPositions.push(vx, vy, vz);
          armFlexRPositions.push(vx, vy, vz);
          armFlexLPositions.push(vx, vy, vz);
        }
      }
      for (let i = 0; i < hIdx.count; i++) {
        indices.push(base + hIdx.getX(i));
      }
      handGeo.dispose();
    }
  }

  // Leg morph target arrays (padded for every upper-body vertex so lengths match identically)
  const enableLegMorph = includePelvisAndLegs;
  const quadRPositions: number[] = [];
  const hamRPositions: number[] = [];
  const quadLPositions: number[] = [];
  const hamLPositions: number[] = [];
  const calfCRPositions: number[] = [];
  const calfSRPositions: number[] = [];
  const calfCLPositions: number[] = [];
  const calfSLPositions: number[] = [];
  if (enableLegMorph) {
    const upperVertCount = positions.length / 3;
    for (let i = 0; i < upperVertCount; i++) {
      const o = i * 3;
      const vx = positions[o];
      const vy = positions[o + 1];
      const vz = positions[o + 2];
      quadRPositions.push(vx, vy, vz);
      hamRPositions.push(vx, vy, vz);
      quadLPositions.push(vx, vy, vz);
      hamLPositions.push(vx, vy, vz);
      if (includeFullLegs) {
        calfCRPositions.push(vx, vy, vz);
        calfSRPositions.push(vx, vy, vz);
        calfCLPositions.push(vx, vy, vz);
        calfSLPositions.push(vx, vy, vz);
      }
    }
  }

  const pushLegNeutralUpper = (vx: number, vy: number, vz: number) => {
    if (enableBreathMorph) {
      breathPositions.push(vx, vy, vz);
      aeroHunchPositions.push(vx, vy, vz);
      uprightExtendPositions.push(vx, vy, vz);
      if (includeSleeves) {
        armFlexRPositions.push(vx, vy, vz);
        armFlexLPositions.push(vx, vy, vz);
      }
    }
  };
  const pushLegNeutralAll = (vx: number, vy: number, vz: number) => {
    pushLegNeutralUpper(vx, vy, vz);
    if (enableLegMorph) {
      quadRPositions.push(vx, vy, vz);
      hamRPositions.push(vx, vy, vz);
      quadLPositions.push(vx, vy, vz);
      hamLPositions.push(vx, vy, vz);
      if (includeFullLegs) {
        calfCRPositions.push(vx, vy, vz);
        calfSRPositions.push(vx, vy, vz);
        calfCLPositions.push(vx, vy, vz);
        calfSLPositions.push(vx, vy, vz);
      }
    }
  };

  // Watertight 48 -> 2x28 Pelvis, Crotch-Bridge & Continuous Thighs / Calves / Feet
  if (includePelvisAndLegs) {
    const [hipBoneRIdx, hipBoneLIdx] = hipBoneIndices;
    const kneeBoneRIdx = 15;
    const kneeBoneLIdx = 16;
    const ankleBoneRIdx = 17;
    const ankleBoneLIdx = 18;
    const legFrameX = new THREE.Vector3(1, 0, 0);
    const legFramePost = LEG_REST_ANT.clone().negate(); // +sinA = posterior, -sinA = anterior
    const legUpY = LEG_REST_DIR.clone().negate();

    // Build ring 0 (waist/iliac seam at sliceStart = 0, radialSegs = 48)
    const pRingVerts: number[][] = [];
    const ring0Pelvis: number[] = [];
    for (let j = 0; j < radialSegs; j++) {
      ring0Pelvis.push(j); // i = 0 starts at vertex index 0
    }
    pRingVerts.push(ring0Pelvis);

    const pelvisBasePts: THREE.Vector3[] = [];
    const pelvisColors: Array<[number, number, number]> = [];
    for (let j = 0; j < radialSegs; j++) {
      const o = j * 3;
      pelvisBasePts.push(new THREE.Vector3(positions[o], positions[o + 1], positions[o + 2]));
      pelvisColors.push([colors[o], colors[o + 1], colors[o + 2]]);
    }

    // Target rim p = 4 around iliac/trochanter/glute/pubic arch (clears bike saddle deck & rails)
    const pelvisRimPt = (j: number, inf: number): THREE.Vector3 => {
      const theta = (j / radialSegs) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const absX = Math.abs(cosT);
      const post = Math.max(0, sinT);
      const ant = Math.max(0, -sinT);
      const gluteCheek = post * gauss(absX, 0.56, 0.34) * 0.018;
      const gluteCleft = post * gauss(cosT, 0, 0.16) * 0.008;
      const x = cosT * (0.132 + inf);
      // Keep rear/ischial & pubic line cleanly above bike saddle deck/rails even in deep aero tuck
      const y = -0.03 - ant * 0.004 - absX * 0.004 - inf * 0.2;
      const z =
        post * (-0.056 - gluteCheek + gluteCleft - inf) +
        ant * (0.036 + inf * 0.75) +
        (1 - post - ant) * 0.0;
      return new THREE.Vector3(x, y, z);
    };

    const pelvisRimBasePts: THREE.Vector3[] = [];
    const pelvisRimInfPts: THREE.Vector3[] = [];
    for (let j = 0; j < radialSegs; j++) {
      pelvisRimBasePts.push(pelvisRimPt(j, 0));
      pelvisRimInfPts.push(pelvisRimPt(j, radialInflate));
    }

    const pRings = 4;
    for (let p = 1; p <= pRings; p++) {
      const f = p / pRings;
      const curRing: number[] = [];
      for (let j = 0; j < radialSegs; j++) {
        const theta = (j / radialSegs) * Math.PI * 2;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        const absX = Math.abs(cosT);
        const post = Math.max(0, sinT);
        const startPt = pelvisBasePts[j];
        const endPt = pelvisRimInfPts[j];

        // Smooth convex gluteal & greater-trochanter swell mid-pelvis
        const gluteBell = Math.sin(f * Math.PI) * post * gauss(absX, 0.58, 0.34) * 0.012;
        const hipBell = Math.sin(f * Math.PI) * Math.pow(absX, 1.4) * 0.004;
        // Outward-biased hip-flexion groin creases & side flatlock panel seam on bib shorts
        let pelvisClothZ = 0;
        let pelvisClothX = 0;
        if (radialInflate > 0.002) {
          const ant = Math.max(0, -sinT);
          if (ant > 0.1) {
            const groinWave = Math.sin(f * Math.PI * 6.5 + absX * 2.6) * 0.5 + 0.5;
            pelvisClothZ = groinWave * Math.sin(f * Math.PI) * ant * 0.0014;
          }
          pelvisClothX = Math.sign(cosT || 1) * gauss(absX, 0.94, 0.07) * 0.0009;
        }
        const vx = startPt.x + (endPt.x - startPt.x) * f + Math.sign(cosT || 1) * hipBell + pelvisClothX;
        const vy = startPt.y + (endPt.y - startPt.y) * f;
        const vz = startPt.z + (endPt.z - startPt.z) * f - gluteBell + pelvisClothZ;

        const newIdx = positions.length / 3;
        curRing.push(newIdx);
        positions.push(vx, vy, vz);
        uvs.push(j / radialSegs, -f * 0.25);

        if (radialInflate > 0 && colorSample) {
          const [cr, cg, cb] = colorSample(0, theta);
          const ant = Math.max(0, -sinT);
          let pelvisAO = 1;
          if (ant > 0.1) {
            const groinWave = Math.sin(f * Math.PI * 6.5 + absX * 2.6);
            pelvisAO -= Math.max(0, -groinWave) * Math.sin(f * Math.PI) * ant * 0.075;
          }
          pelvisAO -= gauss(absX, 0.94, 0.05) * 0.06;
          colors.push(cr * pelvisAO, cg * pelvisAO, cb * pelvisAO);
        } else {
          const gluteShade = post > 0 ? gauss(cosT, 0, 0.16) * post * 0.06 : 0;
          const baseC = pelvisColors[j];
          colors.push(
            Math.max(0.84, baseC[0] - gluteShade),
            Math.max(0.84, baseC[1] - gluteShade),
            Math.max(0.84, baseC[2] - gluteShade),
          );
        }

        // 1:1 shared Pelvis -> Hip weight ramp across p=3..4 (zero shear across body & shorts)
        const latMask = smoothstep01((absX - 0.18) / 0.65);
        const wHip =
          p <= 2
            ? 0
            : p === 3
              ? 0.12 * latMask
              : 0.3 * latMask;
        if (wHip > 0.001) {
          const hb = cosT >= 0 ? hipBoneLIdx : hipBoneRIdx;
          skinIndices.push(0, hb, 0, 0);
          skinWeights.push(1 - wHip, wHip, 0, 0);
        } else {
          skinIndices.push(0, 0, 0, 0);
          skinWeights.push(1, 0, 0, 0);
        }
        pushLegNeutralAll(vx, vy, vz);
      }
      pRingVerts.push(curRing);

      // Outward CCW winding stepping downward (c - a) x (b - a) = (DOWN) x (+X) = +Z outward front
      const prevRing = pRingVerts[p - 1];
      for (let j = 0; j < radialSegs; j++) {
        const jn = (j + 1) % radialSegs;
        const a = prevRing[j];
        const b = prevRing[jn];
        const c = curRing[j];
        const d = curRing[jn];
        indices.push(a, c, b, b, c, d);
      }
    }

    // 3 shared perineal/ischial midline bridge vertices m1..m3 connecting front p4[36] -> rear p4[12]
    const mBasePts = [
      new THREE.Vector3(0, -0.036, 0.018),
      new THREE.Vector3(0, -0.036, -0.006),
      new THREE.Vector3(0, -0.034, -0.03),
    ];
    const mVerts: number[] = [];
    const midOff = radialInflate > 0 ? -radialInflate * 0.75 : 0;
    for (let mi = 0; mi < 3; mi++) {
      const mp = mBasePts[mi];
      const vx = mp.x;
      const vy = mp.y + midOff;
      const vz = mp.z;
      const newIdx = positions.length / 3;
      mVerts.push(newIdx);
      positions.push(vx, vy, vz);
      uvs.push(0.5, -0.3);
      if (radialInflate > 0 && colorSample) {
        const [cr, cg, cb] = colorSample(0, Math.PI * 1.5);
        colors.push(cr * 0.94, cg * 0.94, cb * 0.94);
      } else {
        colors.push(0.86, 0.85, 0.83);
      }
      skinIndices.push(0, 0, 0, 0);
      skinWeights.push(1, 0, 0, 0);
      pushLegNeutralAll(vx, vy, vz);
    }

    const p4 = pRingVerts[pRings];
    const thighSteps = includeFullLegs ? 14 : 10;
    const thighMaxT = includeFullLegs ? 1.0 : legEndT;

    for (const side of [1, -1] as const) {
      const hipBoneIdx = side === -1 ? hipBoneRIdx : hipBoneLIdx;
      const kneeBoneIdx = side === -1 ? kneeBoneRIdx : kneeBoneLIdx;
      const ankleBoneIdx = side === -1 ? ankleBoneRIdx : ankleBoneLIdx;

      // Exact 28-vertex CCW leg opening loop (2-manifold opposite traversal on m1..m3!)
      const loopVerts: number[] = [];
      const loopBasePts: THREE.Vector3[] = [];
      const loopIsMidline: boolean[] = [];
      if (side === 1) {
        // Left (+X): p4[36..47], p4[0..12], m3, m2, m1
        for (let j = 36; j < 48; j++) {
          loopVerts.push(p4[j]);
          loopBasePts.push(pelvisRimBasePts[j]);
          loopIsMidline.push(j === 36);
        }
        for (let j = 0; j <= 12; j++) {
          loopVerts.push(p4[j]);
          loopBasePts.push(pelvisRimBasePts[j]);
          loopIsMidline.push(j === 12);
        }
        for (const mi of [2, 1, 0]) {
          loopVerts.push(mVerts[mi]);
          loopBasePts.push(mBasePts[mi]);
          loopIsMidline.push(true);
        }
      } else {
        // Right (-X): p4[12..36], m1, m2, m3
        for (let j = 12; j <= 36; j++) {
          loopVerts.push(p4[j]);
          loopBasePts.push(pelvisRimBasePts[j]);
          loopIsMidline.push(j === 12 || j === 36);
        }
        for (const mi of [0, 1, 2]) {
          loopVerts.push(mVerts[mi]);
          loopBasePts.push(mBasePts[mi]);
          loopIsMidline.push(true);
        }
      }

      const loopLen = loopVerts.length; // 28
      const baseCenter = new THREE.Vector3();
      const ring0Pos: THREE.Vector3[] = [];
      for (let k = 0; k < loopLen; k++) {
        baseCenter.add(loopBasePts[k]);
        const o = loopVerts[k] * 3;
        ring0Pos.push(new THREE.Vector3(positions[o], positions[o + 1], positions[o + 2]));
      }
      baseCenter.multiplyScalar(1 / loopLen);
      const ring0Offsets = ring0Pos.map((p) => p.clone().sub(baseCenter));
      const loopAngles = loopBasePts.map((p) => {
        const d = p.clone().sub(baseCenter);
        return Math.atan2(d.dot(legFramePost), d.dot(legFrameX));
      });

      const hjc = new THREE.Vector3(side * HJC_HALF_WIDTH, 0, 0);
      const kneeRest = hjc.clone().addScaledVector(LEG_REST_DIR, thighLengthM);
      const ankleRest = kneeRest.clone().addScaledVector(LEG_REST_DIR, shinLengthM);
      const legCenter = new THREE.Vector3();
      const allLegRings: number[][] = [loopVerts];

      // Thigh rings tr = 1..thighSteps (1..10 stops at 0.69 for bibShortsShell; 1..14 reaches knee)
      for (let tr = 1; tr <= thighSteps; tr++) {
        const t = (tr / thighSteps) * thighMaxT;
        const blendShape = smoothstep01(t / 0.34);
        const rawCenter = hjc.clone().addScaledVector(LEG_REST_DIR, t * thighLengthM);
        legCenter.lerpVectors(baseCenter, rawCenter, blendShape);

        // Skin inset under bib shorts (t <= 0.69) fading cleanly to 0 across t = 0.69..0.82
        const inset =
          radialInflate > 0
            ? 0
            : t <= 0.69
              ? -0.0014
              : t < 0.82
                ? -0.0014 * (1 - smoothstep01((t - 0.69) / 0.13))
                : 0;

        // 1:1 shared Pelvis -> Hip weight blend (and Hip -> Knee for full legs)
        let wPelv = 0;
        let wHip = 1;
        let wKnee = 0;
        if (tr === 1) {
          wPelv = 0.5;
          wHip = 0.5;
        } else if (tr === 2) {
          wPelv = 0.25;
          wHip = 0.75;
        } else if (tr === 3) {
          wPelv = 0.1;
          wHip = 0.9;
        } else if (includeFullLegs && tr === 12) {
          wHip = 0.8;
          wKnee = 0.2;
        } else if (includeFullLegs && tr === 13) {
          wHip = 0.5;
          wKnee = 0.5;
        } else if (includeFullLegs && tr === 14) {
          wHip = 0.18;
          wKnee = 0.82;
        }

        const prevRing = allLegRings[allLegRings.length - 1];
        const curRing: number[] = [];

        for (let k = 0; k < loopLen; k++) {
          const ang = loopAngles[k];
          const cosA = Math.cos(ang);
          const sinA = Math.sin(ang);
          const ant = Math.max(0, -sinA);
          const post = Math.max(0, sinA);
          const outboard = Math.max(0, side * cosA);
          const inboard = Math.max(0, -side * cosA);

          const baseR = 0.078 * (1 - t * 0.42) + radialInflate + inset;
          const rectus = gauss(t, 0.42, 0.24) * Math.pow(ant, 1.4) * 0.011;
          const vastusLat = gauss(t, 0.46, 0.22) * Math.pow(outboard, 1.5) * 0.0095;
          const vmo = gauss(t, 0.74, 0.13) * Math.pow(inboard, 1.3) * Math.pow(ant, 0.75) * 0.0105;
          const hamstring = gauss(t, 0.44, 0.24) * Math.pow(post, 1.5) * 0.008;
          const trochanter = Math.pow(outboard, 1.2) * gauss(t, 0.08, 0.14) * 0.012;
          // Outward-biased bib shorts creases, flatlock side seams & silicone leg-gripper ridge
          let bibRelief = 0;
          let bibAO = 1;
          if (radialInflate > 0.002 && !includeFullLegs) {
            // Front hip/groin flexion folds
            if (t <= 0.32 && ant > 0.08) {
              const hipEnv = Math.sin((t / 0.32) * Math.PI) * ant;
              const hipWave = Math.sin(t * 36 - inboard * 3.2);
              bibRelief += (hipWave * 0.5 + 0.5) * hipEnv * 0.002;
              bibAO -= Math.max(0, -hipWave) * hipEnv * 0.14;
            }
            // Subtle diagonal tension ridges along inner/outer quad
            if (t >= 0.14 && t <= 0.62) {
              const quadEnv = Math.sin(((t - 0.14) / 0.48) * Math.PI) * (0.45 + 0.55 * Math.max(outboard, inboard));
              const diagWave = Math.sin(t * 26 - outboard * 3.8 + ant * 1.4);
              bibRelief += (diagWave * 0.5 + 0.5) * quadEnv * 0.0016;
              bibAO -= Math.max(0, -diagWave) * quadEnv * 0.11;
            }
            // Crisp side flatlock panel seam line along outboard flank
            const sideSeam = gauss(outboard, 0.88, 0.09);
            bibRelief += sideSeam * 0.0012;
            bibAO -= gauss(outboard, 0.88, 0.065) * 0.14;
            // Subtle silicone leg-gripper band ridge at thigh cuff (t >= 0.642)
            if (t >= 0.635) {
              const gripT = Math.min(1, (t - 0.635) / 0.055);
              bibRelief += smoothstep01(gripT / 0.25) * 0.0016;
              if (t >= 0.638 && t <= 0.654) {
                bibAO -= 0.12;
              }
            }
          }
          const r = Math.max(
            0.036,
            baseR + rectus + vastusLat + vmo + hamstring + trochanter + bibRelief,
          );

          const ox = cosA * r * 0.92;
          const oz = sinA * r * 1.08;
          const targetDx = legFrameX.x * ox + legFramePost.x * oz;
          const targetDy = legFrameX.y * ox + legFramePost.y * oz;
          const targetDz = legFrameX.z * ox + legFramePost.z * oz;

          const d0 = ring0Offsets[k];
          const vx = legCenter.x + d0.x + (targetDx - d0.x) * blendShape;
          const vy = legCenter.y + d0.y + (targetDy - d0.y) * blendShape;
          const vz = legCenter.z + d0.z + (targetDz - d0.z) * blendShape;

          const newIdx = positions.length / 3;
          curRing.push(newIdx);
          positions.push(vx, vy, vz);
          uvs.push(k / loopLen, -0.3 - t * 0.7);

          if (legColorSample) {
            const [cr, cg, cb] = legColorSample(side, t, cosA, sinA);
            colors.push(cr * bibAO, cg * bibAO, cb * bibAO);
          } else {
            const quadSplit = gauss(t, 0.45, 0.22) * Math.pow(ant, 1.6) * gauss(cosA, 0.28 * side, 0.22) * 0.08;
            const vmoPeak = gauss(t, 0.72, 0.13) * inboard * ant * 0.05;
            const hamSplit = gauss(t, 0.45, 0.2) * Math.pow(post, 2) * gauss(cosA, 0, 0.25) * 0.07;
            const s = Math.max(0.84, Math.min(1.06, 1 + vmoPeak - quadSplit - hamSplit));
            colors.push(s, s * 0.99, s * 0.97);
          }

          if (wPelv > 0) {
            const pWt = tr === 1 && loopIsMidline[k] ? 0.65 : wPelv;
            skinIndices.push(0, hipBoneIdx, 0, 0);
            skinWeights.push(pWt, 1 - pWt, 0, 0);
          } else if (wKnee > 0) {
            skinIndices.push(hipBoneIdx, kneeBoneIdx, 0, 0);
            skinWeights.push(wHip, wKnee, 0, 0);
          } else {
            skinIndices.push(hipBoneIdx, 0, 0, 0);
            skinWeights.push(1, 0, 0, 0);
          }

          // Upper morph targets stay neutral on legs
          pushLegNeutralUpper(vx, vy, vz);

          // Quad contraction & hamstring pull/stretch morph targets (1:1 shared with bibShortsShell!)
          if (enableLegMorph) {
            const env = Math.sin(Math.max(0, Math.min(1, t)) * Math.PI);
            const qDr =
              (gauss(t, 0.4, 0.23) * Math.pow(ant, 1.15) * 0.0155 +
                gauss(t, 0.44, 0.2) * Math.pow(outboard, 1.2) * 0.0085 +
                gauss(t, 0.72, 0.14) * inboard * ant * 0.0075 -
                gauss(t, 0.46, 0.24) * Math.pow(post, 1.4) * 0.0038) *
              env;
            const qAlong = -0.02 * gauss(t, 0.46, 0.22) * env * (0.35 + 0.65 * ant);
            const qx = vx + legFrameX.x * (cosA * qDr * 0.92) + legFramePost.x * (sinA * qDr * 1.08) + legUpY.x * qAlong;
            const qy = vy + legFrameX.y * (cosA * qDr * 0.92) + legFramePost.y * (sinA * qDr * 1.08) + legUpY.y * qAlong;
            const qz = vz + legFrameX.z * (cosA * qDr * 0.92) + legFramePost.z * (sinA * qDr * 1.08) + legUpY.z * qAlong;

            const hDr =
              (gauss(t, 0.46, 0.21) * Math.pow(post, 1.15) * 0.0095 -
                gauss(t, 0.42, 0.24) * Math.pow(ant, 1.2) * 0.0052) *
              env;
            const hAlong = 0.014 * gauss(t, 0.46, 0.24) * env * (0.35 + 0.65 * ant);
            const hx = vx + legFrameX.x * (cosA * hDr * 0.92) + legFramePost.x * (sinA * hDr * 1.08) + legUpY.x * hAlong;
            const hy = vy + legFrameX.y * (cosA * hDr * 0.92) + legFramePost.y * (sinA * hDr * 1.08) + legUpY.y * hAlong;
            const hz = vz + legFrameX.z * (cosA * hDr * 0.92) + legFramePost.z * (sinA * hDr * 1.08) + legUpY.z * hAlong;

            if (side === -1) {
              quadRPositions.push(qx, qy, qz);
              hamRPositions.push(hx, hy, hz);
              quadLPositions.push(vx, vy, vz);
              hamLPositions.push(vx, vy, vz);
            } else {
              quadRPositions.push(vx, vy, vz);
              hamRPositions.push(vx, vy, vz);
              quadLPositions.push(qx, qy, qz);
              hamLPositions.push(hx, hy, hz);
            }
            if (includeFullLegs) {
              calfCRPositions.push(vx, vy, vz);
              calfSRPositions.push(vx, vy, vz);
              calfCLPositions.push(vx, vy, vz);
              calfSLPositions.push(vx, vy, vz);
            }
          }
        }

        for (let k = 0; k < loopLen; k++) {
          const kn = (k + 1) % loopLen;
          const q0 = prevRing[k];
          const q1 = prevRing[kn];
          const q2 = curRing[k];
          const q3 = curRing[kn];
          indices.push(q0, q2, q1, q1, q2, q3);
        }
        allLegRings.push(curRing);
      }

      // Full lower leg continuation: sculpted calves (100% KneeR/L), ankle dome, & merged bare feet (100% AnkleR/L)
      if (includeFullLegs) {
        const calfSteps = 12;
        for (let cr = 1; cr <= calfSteps; cr++) {
          const t = cr / calfSteps;
          const cPt = kneeRest.clone().addScaledVector(LEG_REST_DIR, t * shinLengthM);
          const prevRing = allLegRings[allLegRings.length - 1];
          const curRing: number[] = [];

          for (let k = 0; k < loopLen; k++) {
            const ang = loopAngles[k];
            const cosA = Math.cos(ang);
            const sinA = Math.sin(ang);
            const ant = Math.max(0, -sinA);
            const post = Math.max(0, sinA);
            const outboard = Math.max(0, side * cosA);
            const inboard = Math.max(0, -side * cosA);

            const baseR = 0.045 * (1 - t * 0.39);
            const medialHead =
              gauss(t, 0.36, 0.145) * Math.pow(post, 1.1) * Math.pow(0.45 + 0.55 * inboard, 1.2) * 0.021;
            const lateralHead =
              gauss(t, 0.29, 0.13) * Math.pow(post, 1.1) * Math.pow(0.45 + 0.55 * outboard, 1.2) * 0.017;
            const splitGroove =
              gauss(t, 0.38, 0.12) * Math.pow(post, 4) * gauss(cosA, 0, 0.22) * 0.004;
            const malleolus = gauss(t, 0.9, 0.06) * Math.pow(Math.abs(cosA), 2) * 0.003;
            const shinFlat = ant > 0.4 ? -ant * gauss(t, 0.35, 0.25) * 0.003 : 0;
            const achillesPinch =
              t > 0.55 ? gauss(t, 0.78, 0.16) * (1 - post * 0.65) * 0.004 : 0;
            const r = Math.max(
              0.019,
              baseR + medialHead + lateralHead - splitGroove + malleolus + shinFlat - achillesPinch,
            );
            const ox = cosA * r * 0.89;
            const oz = sinA * r * (1.02 + post * 0.08);
            const vx = cPt.x + legFrameX.x * ox + legFramePost.x * oz;
            const vy = cPt.y + legFrameX.y * ox + legFramePost.y * oz;
            const vz = cPt.z + legFrameX.z * ox + legFramePost.z * oz;

            const newIdx = positions.length / 3;
            curRing.push(newIdx);
            positions.push(vx, vy, vz);
            uvs.push(k / loopLen, -1.0 - t * 0.8);

            const calfSplit = gauss(t, 0.36, 0.14) * Math.pow(post, 3.2) * gauss(cosA, 0, 0.22) * 0.1;
            const achillesBorder = gauss(t, 0.78, 0.16) * post * gauss(Math.abs(cosA), 0.45, 0.2) * 0.08;
            const shinHighlight = gauss(t, 0.45, 0.28) * Math.pow(ant, 2.2) * 0.045;
            const s = Math.max(0.84, Math.min(1.06, 1 + shinHighlight - calfSplit - achillesBorder));
            colors.push(s, s * 0.99, s * 0.97);

            skinIndices.push(kneeBoneIdx, 0, 0, 0);
            skinWeights.push(1, 0, 0, 0);
            pushLegNeutralUpper(vx, vy, vz);
            quadRPositions.push(vx, vy, vz);
            hamRPositions.push(vx, vy, vz);
            quadLPositions.push(vx, vy, vz);
            hamLPositions.push(vx, vy, vz);

            const env = Math.sin(t * Math.PI);
            const cDr =
              ((gauss(t, 0.35, 0.14) * (0.45 + 0.55 * inboard) +
                gauss(t, 0.28, 0.13) * (0.45 + 0.55 * outboard)) *
                0.55 *
                Math.pow(post, 1.05) *
                0.0145 +
                (t > 0.6 ? -gauss(t, 0.78, 0.14) * 0.0024 : 0)) *
              env;
            const cAlong = 0.028 * gauss(t, 0.34, 0.18) * env * (0.35 + 0.65 * post);
            const cx = vx + legFrameX.x * (cosA * cDr * 0.89) + legFramePost.x * (sinA * cDr * 1.08) + legUpY.x * cAlong;
            const cy = vy + legFrameX.y * (cosA * cDr * 0.89) + legFramePost.y * (sinA * cDr * 1.08) + legUpY.y * cAlong;
            const cz = vz + legFrameX.z * (cosA * cDr * 0.89) + legFramePost.z * (sinA * cDr * 1.08) + legUpY.z * cAlong;

            const sDr =
              (gauss(t, 0.34, 0.18) * Math.pow(ant, 1.2) * 0.0042 -
                gauss(t, 0.34, 0.16) * Math.pow(post, 1.1) * 0.0052) *
              env;
            const sAlong = -0.022 * gauss(t, 0.36, 0.18) * env * (0.35 + 0.65 * post);
            const sx = vx + legFrameX.x * (cosA * sDr * 0.89) + legFramePost.x * (sinA * sDr * 1.04) + legUpY.x * sAlong;
            const sy = vy + legFrameX.y * (cosA * sDr * 0.89) + legFramePost.y * (sinA * sDr * 1.04) + legUpY.y * sAlong;
            const sz = vz + legFrameX.z * (cosA * sDr * 0.89) + legFramePost.z * (sinA * sDr * 1.04) + legUpY.z * sAlong;

            if (side === -1) {
              calfCRPositions.push(cx, cy, cz);
              calfSRPositions.push(sx, sy, sz);
              calfCLPositions.push(vx, vy, vz);
              calfSLPositions.push(vx, vy, vz);
            } else {
              calfCRPositions.push(vx, vy, vz);
              calfSRPositions.push(vx, vy, vz);
              calfCLPositions.push(cx, cy, cz);
              calfSLPositions.push(sx, sy, sz);
            }
          }

          for (let k = 0; k < loopLen; k++) {
            const kn = (k + 1) % loopLen;
            const q0 = prevRing[k];
            const q1 = prevRing[kn];
            const q2 = curRing[k];
            const q3 = curRing[kn];
            indices.push(q0, q2, q1, q1, q2, q3);
          }
          allLegRings.push(curRing);
        }

        // Closed outward 28-triangle ankle cap (100% Knee bone)
        const capIdx = positions.length / 3;
        positions.push(ankleRest.x, ankleRest.y, ankleRest.z);
        uvs.push(0.5, -1.8);
        colors.push(0.94, 0.93, 0.91);
        skinIndices.push(kneeBoneIdx, 0, 0, 0);
        skinWeights.push(1, 0, 0, 0);
        pushLegNeutralAll(ankleRest.x, ankleRest.y, ankleRest.z);
        const ankleRing = allLegRings[allLegRings.length - 1];
        for (let k = 0; k < loopLen; k++) {
          const kn = (k + 1) % loopLen;
          indices.push(capIdx, ankleRing[kn], ankleRing[k]);
        }

        // Append sculpted bare anatomical foot (100% AnkleR=17 / AnkleL=18)
        const footOrigin = ankleRest.clone().add(FOOT_ANKLE_TO_CLEAT_LOCAL);
        const footGeo = buildAnatomicalFootGeometry(side);
        const fPos = footGeo.attributes.position as THREE.BufferAttribute;
        const fUv = footGeo.attributes.uv as THREE.BufferAttribute;
        const fCol = footGeo.attributes.color as THREE.BufferAttribute;
        const fIdx = footGeo.getIndex()!;
        const fBase = positions.length / 3;
        for (let i = 0; i < fPos.count; i++) {
          const vx = fPos.getX(i) + footOrigin.x;
          const vy = fPos.getY(i) + footOrigin.y;
          const vz = fPos.getZ(i) + footOrigin.z;
          positions.push(vx, vy, vz);
          uvs.push(fUv.getX(i), fUv.getY(i));
          colors.push(fCol.getX(i), fCol.getY(i), fCol.getZ(i));
          skinIndices.push(ankleBoneIdx, 0, 0, 0);
          skinWeights.push(1, 0, 0, 0);
          pushLegNeutralAll(vx, vy, vz);
        }
        for (let i = 0; i < fIdx.count; i++) {
          indices.push(fBase + fIdx.getX(i));
        }
        footGeo.dispose();
      }
    }
  }

  if (closeEnds) {
    // Bottom cap (only when pelvis & legs are NOT extruded from the bottom ring)
    if (!includePelvisAndLegs) {
      const botCenter = spinePoint(sliceStart);
      const botCenterIdx = positions.length / 3;
      const [bcr, bcg, bcb] = sampleColor(sliceStart, 0);
      positions.push(botCenter.x, botCenter.y, botCenter.z);
      uvs.push(0.5, 0.5);
      colors.push(bcr, bcg, bcb);
      pushTorsoSkinWeight(sliceStart, 0);
      pushLegNeutralAll(botCenter.x, botCenter.y, botCenter.z);
      const botRingStart = positions.length / 3;
      for (let j = 0; j <= radialSegs; j++) {
        pushTorsoVertex(sliceStart, (j / radialSegs) * Math.PI * 2, 0, true);
      }
      for (let j = 0; j < radialSegs; j++) {
        indices.push(botCenterIdx, botRingStart + j + 1, botRingStart + j);
      }
    }

    // Top cap (only when neither neck nor head is extruded from the top ring)
    if (!hasNeck) {
      const topCenter = spinePoint(sliceEnd);
      const topCenterIdx = positions.length / 3;
      const [tcr, tcg, tcb] = sampleColor(sliceEnd, 0);
      positions.push(topCenter.x, topCenter.y, topCenter.z);
      uvs.push(0.5, 0.5);
      colors.push(tcr, tcg, tcb);
      pushTorsoSkinWeight(sliceEnd, 0);
      pushLegNeutralAll(topCenter.x, topCenter.y, topCenter.z);
      const topRingStart = positions.length / 3;
      for (let j = 0; j <= radialSegs; j++) {
        pushTorsoVertex(sliceEnd, (j / radialSegs) * Math.PI * 2, 1, true);
      }
      for (let j = 0; j < radialSegs; j++) {
        indices.push(topCenterIdx, topRingStart + j, topRingStart + j + 1);
      }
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

  const targets: Float32Array[] = [];
  if (enableBreathMorph) {
    targets.push(
      new Float32Array(breathPositions),
      new Float32Array(aeroHunchPositions),
      new Float32Array(uprightExtendPositions),
    );
    if (includeSleeves) {
      targets.push(new Float32Array(armFlexRPositions), new Float32Array(armFlexLPositions));
    }
  }
  if (enableLegMorph) {
    targets.push(
      new Float32Array(quadRPositions),
      new Float32Array(hamRPositions),
      new Float32Array(quadLPositions),
      new Float32Array(hamLPositions),
    );
    if (includeFullLegs) {
      targets.push(
        new Float32Array(calfCRPositions),
        new Float32Array(calfSRPositions),
        new Float32Array(calfCLPositions),
        new Float32Array(calfSLPositions),
      );
    }
  }
  if (targets.length > 0) {
    attachRelativeMorphTargets(geo, targets);
  }
  return geo;
}

/**
 * Evaluates a point along the jersey's front zipper centerline (`u = 0.125..0.935`
 * on the chest, plus the 2 standing-collar rings `n = 1, 2` on the bottom neck).
 */
export function sampleJerseyCollarFrontPoint(n: number, radialInflate: number = 0.0072): THREE.Vector3 {
  const outPos = new THREE.Vector3();
  const outDir = new THREE.Vector3();
  sampleNeckRingPoint(n, 36, 48, 0.935, radialInflate, outPos, outDir);
  return outPos;
}

/**
 * Sleek flat aero jersey collar trim ring tracing the exact top rim of the 2-ring
 * standing collar (`n = 2`), authored in `neckBone` local space (relative to
 * `NECK_BASE_REST`) so it tracks cervical neck flexion/tilt with zero drift.
 */
export function buildJerseyCollarTrimGeometry(radialInflate: number = 0.0072): THREE.BufferGeometry {
  const radialSegs = 48;
  const pts: THREE.Vector3[] = [];
  const outPos = new THREE.Vector3();
  const outDir = new THREE.Vector3();

  for (let j = 0; j < radialSegs; j++) {
    sampleNeckRingPoint(2, j, radialSegs, 0.935, radialInflate, outPos, outDir);
    pts.push(outPos.clone().sub(NECK_BASE_REST));
  }

  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 48, 0.0042, 8, true);
}
