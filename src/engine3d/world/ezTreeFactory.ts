import * as THREE from 'three';
import type { ScenicTheme } from '../../types/ride';

export const EZ_TREE_SPECIES = [
  'norway-spruce',
  'european-larch',
  'swiss-stone-pine',
  'alpine-birch',
  'monterey-cypress',
  'coast-live-oak',
  'japanese-maple',
  'sugi-cedar',
  'hinoki-cypress',
] as const;

export type EzTreeSpeciesId = (typeof EZ_TREE_SPECIES)[number];

const THEME_WOODY_SPECIES: Record<ScenicTheme, readonly EzTreeSpeciesId[]> = {
  alpine: ['norway-spruce', 'european-larch', 'swiss-stone-pine', 'alpine-birch'],
  coastal: ['monterey-cypress', 'coast-live-oak'],
  kyoto: ['japanese-maple', 'sugi-cedar', 'hinoki-cypress'],
};

interface EzTreeVariant {
  group: THREE.Group;
  targetHeightM: number;
}

export interface EzTreeTemplateCache {
  theme: ScenicTheme;
  templates: Map<EzTreeSpeciesId, EzTreeVariant[]>;
  geometries: Set<THREE.BufferGeometry>;
  materials: Set<THREE.Material>;
}

const TEXTURE_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'alphaMap',
  'emissiveMap',
] as const;

interface SpeciesSpec {
  preset:
    | 'Ash Small'
    | 'Ash Medium'
    | 'Aspen Small'
    | 'Aspen Medium'
    | 'Bush 2'
    | 'Oak Small'
    | 'Oak Medium'
    | 'Pine Small'
    | 'Pine Medium';
  barkType: 'birch' | 'oak' | 'pine' | 'willow';
  barkTint: number;
  leafType: 'ash' | 'aspen' | 'pine' | 'oak';
  leafTints: readonly number[];
  heightsM: readonly number[];
  seeds: readonly number[];
  leafCountScale?: number;
  leafSizeScale?: number;
  gnarlinessScale?: number;
  windForce?: { x: number; y: number; z: number; strength: number };
  alphaTest?: number;
}

const SPECIES_SPECS: Record<EzTreeSpeciesId, SpeciesSpec> = {
  'norway-spruce': {
    preset: 'Pine Medium',
    barkType: 'pine',
    barkTint: 0xdccfc2,
    leafType: 'pine',
    leafTints: [0xd2f0da, 0xc4e8ce, 0xdef5e2],
    heightsM: [8.8, 10.6, 12.0],
    seeds: [13977, 24103, 35729],
    leafCountScale: 0.9,
    alphaTest: 0.45,
  },
  'european-larch': {
    preset: 'Pine Small',
    barkType: 'pine',
    barkTint: 0xe3d2c3,
    leafType: 'pine',
    leafTints: [0xffe066, 0xffd24d, 0xf2e366],
    heightsM: [7.6, 9.2, 10.4],
    seeds: [41201, 52363],
    leafCountScale: 0.78,
    alphaTest: 0.45,
  },
  'swiss-stone-pine': {
    preset: 'Pine Small',
    barkType: 'pine',
    barkTint: 0xd9ccc0,
    leafType: 'pine',
    leafTints: [0xd6f0d8, 0xc8e6cc],
    heightsM: [6.8, 8.6],
    seeds: [63419, 74587],
    gnarlinessScale: 1.5,
    alphaTest: 0.45,
  },
  'alpine-birch': {
    preset: 'Aspen Medium',
    barkType: 'birch',
    barkTint: 0xffffff,
    leafType: 'aspen',
    leafTints: [0xe0f5be, 0xedf7c6],
    heightsM: [6.0, 7.8],
    seeds: [18020, 29173],
    alphaTest: 0.5,
  },
  'monterey-cypress': {
    preset: 'Oak Small',
    barkType: 'oak',
    barkTint: 0xe0dcd5,
    leafType: 'pine',
    leafTints: [0xccebd4, 0xd8f2de, 0xc0e3ca],
    heightsM: [6.4, 7.9, 8.9],
    seeds: [30895, 44221, 57883],
    gnarlinessScale: 1.65,
    leafSizeScale: 1.25,
    windForce: { x: 0.92, y: 0.28, z: 0.08, strength: 0.022 },
    alphaTest: 0.5,
  },
  'coast-live-oak': {
    preset: 'Oak Small',
    barkType: 'oak',
    barkTint: 0xd4cbc2,
    leafType: 'oak',
    leafTints: [0xd4ebb8, 0xe0f0c2],
    heightsM: [6.2, 8.4],
    seeds: [71233, 82911],
    leafSizeScale: 1.15,
    alphaTest: 0.5,
  },
  'japanese-maple': {
    preset: 'Oak Small',
    barkType: 'oak',
    barkTint: 0xd1cac4,
    leafType: 'oak',
    leafTints: [0xff5a3c, 0xff4733, 0xff8238],
    heightsM: [4.9, 5.9, 6.7],
    seeds: [19447, 32609, 48751],
    leafCountScale: 0.95,
    leafSizeScale: 1.05,
    alphaTest: 0.5,
  },
  'sugi-cedar': {
    preset: 'Pine Medium',
    barkType: 'pine',
    barkTint: 0xe0baa5,
    leafType: 'pine',
    leafTints: [0xc6ebd2, 0xd4f2dc],
    heightsM: [9.8, 12.6],
    seeds: [61333, 73849],
    leafCountScale: 0.95,
    alphaTest: 0.45,
  },
  'hinoki-cypress': {
    preset: 'Pine Small',
    barkType: 'pine',
    barkTint: 0xe6c3ae,
    leafType: 'pine',
    leafTints: [0xd0f0d8, 0xdcf5e2],
    heightsM: [7.0, 9.0],
    seeds: [85427, 94111],
    alphaTest: 0.45,
  },
};

function isBrowserReady(): boolean {
  return typeof window !== 'undefined' && typeof Image !== 'undefined';
}

function createEmptyCache(theme: ScenicTheme): EzTreeTemplateCache {
  return {
    theme,
    templates: new Map(),
    geometries: new Set(),
    materials: new Set(),
  };
}

/**
 * Returns an empty synchronous cache (safe in Node/Vitest where `Image` is unavailable).
 * Use `loadEzTreeTemplateCache(theme)` in the browser to dynamically load `@dgreenheck/ez-tree`.
 */
export function createEzTreeTemplateCache(theme: ScenicTheme): EzTreeTemplateCache {
  return createEmptyCache(theme);
}

/**
 * Dynamically imports `@dgreenheck/ez-tree` in the browser (code-split chunk),
 * generates 2–3 tuned seed variants for each woody species in `theme`,
 * normalizes heights to real-world meters flush at `y = 0`, and marks shared
 * package textures so `disposeObject3D` never disposes global singletons.
 */
export async function loadEzTreeTemplateCache(
  theme: ScenicTheme,
): Promise<EzTreeTemplateCache> {
  const cache = createEmptyCache(theme);
  if (!isBrowserReady()) return cache;

  let ezMod: typeof import('@dgreenheck/ez-tree');
  try {
    ezMod = await import('@dgreenheck/ez-tree');
  } catch (err) {
    console.warn('[ezTreeFactory] Failed to dynamically load @dgreenheck/ez-tree:', err);
    return cache;
  }

  const { Tree } = ezMod;
  const speciesList = THEME_WOODY_SPECIES[theme];

  for (const species of speciesList) {
    const spec = SPECIES_SPECS[species];
    const variants: EzTreeVariant[] = [];

    for (let i = 0; i < spec.seeds.length; i++) {
      try {
        const tree = new Tree();
        tree.loadPreset(spec.preset);
        tree.options.seed = spec.seeds[i];
        tree.options.bark.type = spec.barkType;
        tree.options.bark.tint = spec.barkTint;
        tree.options.bark.flatShading = false;
        tree.options.leaves.type = spec.leafType;
        tree.options.leaves.tint = spec.leafTints[i % spec.leafTints.length];
        tree.options.leaves.billboard = 'double';
        tree.options.leaves.alphaTest = Math.max(0.5, spec.alphaTest ?? 0.5);

        if (spec.leafCountScale !== undefined) {
          tree.options.leaves.count = Math.max(
            4,
            Math.round(tree.options.leaves.count * spec.leafCountScale),
          );
        }
        if (spec.leafSizeScale !== undefined) {
          tree.options.leaves.size *= spec.leafSizeScale;
        }
        if (spec.gnarlinessScale !== undefined) {
          tree.options.branch.gnarliness[0] *= spec.gnarlinessScale;
          tree.options.branch.gnarliness[1] *= spec.gnarlinessScale;
          tree.options.branch.gnarliness[2] *= spec.gnarlinessScale;
        }
        if (spec.windForce) {
          tree.options.branch.force.direction.x = spec.windForce.x;
          tree.options.branch.force.direction.y = spec.windForce.y;
          tree.options.branch.force.direction.z = spec.windForce.z;
          tree.options.branch.force.strength = spec.windForce.strength;
        }

        tree.generate();

        const container = new THREE.Group();
        const upgradeMeshMaterial = (mesh: THREE.Mesh, isLeaves: boolean) => {
          const oldMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
          const oldPhong = oldMat as THREE.MeshPhongMaterial & {
            roughnessMap?: THREE.Texture | null;
          };

          // Preserve ez-tree singleton textures and mark as shared so teardown keeps them intact
          for (const key of TEXTURE_KEYS) {
            const val = (oldPhong as unknown as Record<string, unknown>)[key];
            if (val instanceof THREE.Texture) {
              val.userData = { ...val.userData, shared: true };
            }
          }

          const tintColor = oldPhong?.color
            ? oldPhong.color.clone()
            : new THREE.Color(isLeaves ? spec.leafTints[i % spec.leafTints.length] : spec.barkTint);

          const stdMat = isLeaves
            ? new THREE.MeshStandardMaterial({
                name: 'leaves-std',
                color: tintColor,
                map: oldPhong?.map ?? null,
                emissive: tintColor.clone(),
                emissiveMap: oldPhong?.map ?? null,
                emissiveIntensity: 0.24,
                roughness: 0.82,
                metalness: 0,
                side: THREE.DoubleSide,
                alphaTest: Math.max(0.45, spec.alphaTest ?? 0.5),
              })
            : new THREE.MeshStandardMaterial({
                name: 'branches-std',
                color: tintColor,
                map: oldPhong?.map ?? null,
                normalMap: oldPhong?.normalMap ?? null,
                aoMap: oldPhong?.aoMap ?? null,
                roughnessMap: oldPhong?.roughnessMap ?? null,
                roughness: 0.92,
                metalness: 0,
              });

          if (oldMat instanceof THREE.Material) {
            oldMat.dispose();
          }
          mesh.material = stdMat;
          mesh.castShadow = !isLeaves;
          mesh.receiveShadow = !isLeaves;
          mesh.userData.isEzTree = true;
          cache.materials.add(stdMat);
          if (mesh.geometry instanceof THREE.BufferGeometry) {
            cache.geometries.add(mesh.geometry);
          }
          container.add(mesh);
        };

        if (tree.branchesMesh) upgradeMeshMaterial(tree.branchesMesh, false);
        if (tree.leavesMesh) upgradeMeshMaterial(tree.leavesMesh, true);

        // Normalize to realistic meter height with trunk flush at y = 0
        const targetHeightM = spec.heightsM[i % spec.heightsM.length];
        const box = new THREE.Box3().setFromObject(container);
        const rawH = Math.max(0.5, box.max.y - box.min.y);
        const scale = targetHeightM / rawH;
        container.scale.setScalar(scale);
        container.position.y = -box.min.y * scale;
        container.updateMatrixWorld(true);

        const wrapper = new THREE.Group();
        wrapper.add(container);
        variants.push({ group: wrapper, targetHeightM });
      } catch (err) {
        console.warn(`[ezTreeFactory] Failed generating ${species} variant ${i}:`, err);
      }
    }

    if (variants.length > 0) {
      cache.templates.set(species, variants);
    }
  }

  return cache;
}

/**
 * Clones a cached `ez-tree` template variant for `species` sharing its
 * GPU geometry/materials, adding subtle deterministic scale jitter.
 */
export function cloneEzTreeFromCache(
  cache: EzTreeTemplateCache | undefined,
  species: string,
  seed: number,
): THREE.Group | null {
  if (!cache || cache.templates.size === 0) return null;
  const variants = cache.templates.get(species as EzTreeSpeciesId);
  if (!variants || variants.length === 0) return null;

  const variant = variants[Math.abs(seed) % variants.length];
  const clone = variant.group.clone(true);
  const scaleJitter = 0.9 + ((Math.abs(seed * 31) % 23) / 100);
  clone.scale.setScalar(scaleJitter);
  clone.userData.isEzTree = true;
  return clone;
}

/**
 * Disposes template BufferGeometries and Materials owned by the cache without
 * touching `@dgreenheck/ez-tree`'s module-level singleton textures.
 */
export function disposeEzTreeTemplateCache(cache: EzTreeTemplateCache): void {
  for (const mat of cache.materials) {
    mat.dispose();
  }
  for (const geo of cache.geometries) {
    geo.dispose();
  }
  cache.materials.clear();
  cache.geometries.clear();
  cache.templates.clear();
}
