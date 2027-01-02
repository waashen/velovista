import * as THREE from 'three';

import birchAoUrl from '../../assets/ez-tree/ez-tree-bark-birch-ao.webp';
import birchColorUrl from '../../assets/ez-tree/ez-tree-bark-birch-color.webp';
import birchNormalUrl from '../../assets/ez-tree/ez-tree-bark-birch-normal.webp';
import birchRoughnessUrl from '../../assets/ez-tree/ez-tree-bark-birch-roughness.webp';

import oakAoUrl from '../../assets/ez-tree/ez-tree-bark-oak-ao.webp';
import oakColorUrl from '../../assets/ez-tree/ez-tree-bark-oak-color.webp';
import oakNormalUrl from '../../assets/ez-tree/ez-tree-bark-oak-normal.webp';
import oakRoughnessUrl from '../../assets/ez-tree/ez-tree-bark-oak-roughness.webp';

import pineAoUrl from '../../assets/ez-tree/ez-tree-bark-pine-ao.webp';
import pineColorUrl from '../../assets/ez-tree/ez-tree-bark-pine-color.webp';
import pineNormalUrl from '../../assets/ez-tree/ez-tree-bark-pine-normal.webp';
import pineRoughnessUrl from '../../assets/ez-tree/ez-tree-bark-pine-roughness.webp';

import aspenLeafUrl from '../../assets/ez-tree/ez-tree-leaf-aspen.webp';
import oakLeafUrl from '../../assets/ez-tree/ez-tree-leaf-oak.webp';
import pineLeafUrl from '../../assets/ez-tree/ez-tree-leaf-pine.webp';

export type EzTreeBarkType = 'birch' | 'oak' | 'pine' | 'willow';
export type EzTreeBarkMap = 'ao' | 'color' | 'normal' | 'roughness';
export type EzTreeLeafType = 'ash' | 'aspen' | 'oak' | 'pine';

const BARK_URLS: Record<'birch' | 'oak' | 'pine', Record<EzTreeBarkMap, string>> = {
  birch: {
    ao: birchAoUrl,
    color: birchColorUrl,
    normal: birchNormalUrl,
    roughness: birchRoughnessUrl,
  },
  oak: {
    ao: oakAoUrl,
    color: oakColorUrl,
    normal: oakNormalUrl,
    roughness: oakRoughnessUrl,
  },
  pine: {
    ao: pineAoUrl,
    color: pineColorUrl,
    normal: pineNormalUrl,
    roughness: pineRoughnessUrl,
  },
};

const LEAF_URLS: Record<'aspen' | 'oak' | 'pine', string> = {
  aspen: aspenLeafUrl,
  oak: oakLeafUrl,
  pine: pineLeafUrl,
};

let textureLoader: THREE.TextureLoader | null = null;
const barkCache = new Map<string, THREE.Texture>();
const leafCache = new Map<string, THREE.Texture>();
const requestedBarkKeys = new Set<string>();
const requestedLeafKeys = new Set<string>();

function resolveBarkKey(barkType: string): 'birch' | 'oak' | 'pine' {
  if (barkType === 'birch' || barkType === 'pine' || barkType === 'oak') return barkType;
  return 'oak'; // graceful fallback for unused 'willow'
}

function resolveLeafKey(leafType: string): 'aspen' | 'oak' | 'pine' {
  if (leafType === 'aspen' || leafType === 'pine' || leafType === 'oak') return leafType;
  return 'aspen'; // graceful fallback for unused 'ash'
}

function loadLazyTexture(url: string, srgb: boolean): THREE.Texture {
  let tex: THREE.Texture;
  if (typeof document !== 'undefined' && typeof Image !== 'undefined') {
    if (!textureLoader) {
      textureLoader = new THREE.TextureLoader();
    }
    tex = textureLoader.load(url);
  } else {
    // Node/Vitest-safe 1×1 placeholder texture (no DOM Image loader required)
    const data = new Uint8Array([255, 255, 255, 255]);
    tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
  }
  tex.premultiplyAlpha = true;
  if (srgb) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.userData = { ...tex.userData, shared: true };
  return tex;
}

/**
 * Lazily loads a compact 512×512 WebP bark texture for `barkType` + `fileType`.
 * Unused bark types (e.g. `oak` on alpine routes) are never fetched.
 */
export function getBarkTexture(
  barkType: string,
  fileType: EzTreeBarkMap,
  scale: { x: number; y: number } = { x: 1, y: 1 },
): THREE.Texture {
  const resolved = resolveBarkKey(barkType);
  const key = `${resolved}:${fileType}`;
  requestedBarkKeys.add(key);

  let texture = barkCache.get(key);
  if (!texture) {
    texture = loadLazyTexture(BARK_URLS[resolved][fileType], fileType === 'color');
    barkCache.set(key, texture);
  }

  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.x = scale.x;
  texture.repeat.y = 1 / scale.y;
  return texture;
}

/**
 * Lazily loads a compact 512×512 WebP leaf atlas texture for `leafType`.
 * Unused leaf atlases are never fetched.
 */
export function getLeafTexture(leafType: string): THREE.Texture {
  const resolved = resolveLeafKey(leafType);
  requestedLeafKeys.add(resolved);

  let texture = leafCache.get(resolved);
  if (!texture) {
    texture = loadLazyTexture(LEAF_URLS[resolved], true);
    leafCache.set(resolved, texture);
  }
  return texture;
}

/** Diagnostic accessor for unit tests verifying lazy per-biome texture requests. */
export function getRequestedEzTreeTextureKeys(): {
  bark: string[];
  leaves: string[];
} {
  return {
    bark: [...requestedBarkKeys].sort(),
    leaves: [...requestedLeafKeys].sort(),
  };
}

/** Resets request tracking sets (intended for unit tests only). */
export function resetRequestedEzTreeTextureKeys(): void {
  requestedBarkKeys.clear();
  requestedLeafKeys.clear();
}
