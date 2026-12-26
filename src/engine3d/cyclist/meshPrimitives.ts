import * as THREE from 'three';

const UP_Y = new THREE.Vector3(0, 1, 0);
const _tmpDir = new THREE.Vector3();
const _basisX = new THREE.Vector3();
const _basisZ = new THREE.Vector3();
const _refX = new THREE.Vector3(1, 0, 0);
const _refZ = new THREE.Vector3(0, 0, 1);
const _basisMat = new THREE.Matrix4();

/** Positions and orients a Y-aligned tube/cylinder mesh between two 3D points. */
export function alignSegmentBetween(
  mesh: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiusScale: number = 1,
): void {
  mesh.position.set(
    (a.x + b.x) * 0.5,
    (a.y + b.y) * 0.5,
    (a.z + b.z) * 0.5,
  );

  const dir = _tmpDir.subVectors(b, a);
  const len = dir.length();
  if (len < 0.0005) return;
  dir.multiplyScalar(1 / len);
  mesh.quaternion.setFromUnitVectors(UP_Y, dir);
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

/** Builds a normalized (-0.5..+0.5 along Y) lathe limb geometry for IK alignment. */
export function buildSculptedLimbGeometry(
  topR: number,
  midR: number,
  botR: number,
  midOffset: number = 0.42,
): THREE.LatheGeometry {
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
