import * as THREE from 'three';

const TEXTURE_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
] as const;

/**
 * Recursively disposes all unique BufferGeometries, Materials, and non-shared
 * Textures attached to an Object3D subtree.
 */
export function disposeObject3D(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const skeletons = new Set<THREE.Skeleton>();

  root.traverse((obj) => {
    const withGeo = obj as { geometry?: unknown };
    if (
      withGeo.geometry instanceof THREE.BufferGeometry &&
      withGeo.geometry.userData?.shared !== true
    ) {
      geometries.add(withGeo.geometry);
    }

    const withSkel = obj as { skeleton?: unknown };
    if (withSkel.skeleton instanceof THREE.Skeleton) {
      skeletons.add(withSkel.skeleton);
    }

    const withMat = obj as { material?: unknown };
    if (Array.isArray(withMat.material)) {
      for (const m of withMat.material) {
        if (m instanceof THREE.Material && m.userData?.shared !== true) {
          materials.add(m);
        }
      }
    } else if (
      withMat.material instanceof THREE.Material &&
      withMat.material.userData?.shared !== true
    ) {
      materials.add(withMat.material);
    }
  });

  for (const mat of materials) {
    const record = mat as unknown as Record<string, unknown>;
    for (const key of TEXTURE_KEYS) {
      const value = record[key];
      if (value instanceof THREE.Texture && value.userData?.shared !== true) {
        textures.add(value);
      }
    }
  }

  for (const skel of skeletons) {
    skel.dispose();
  }
  for (const tex of textures) {
    tex.dispose();
  }
  for (const mat of materials) {
    mat.dispose();
  }
  for (const geo of geometries) {
    geo.dispose();
  }
}
