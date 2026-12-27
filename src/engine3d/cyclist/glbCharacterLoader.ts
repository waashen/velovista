import * as THREE from 'three';
import type { RiderPose } from '../../core/dynamics/riderPose';
import type { ApparelCatalogItem } from '../../types/ride';
import { disposeObject3D } from '../core/disposeObject3D';
import { createHoloReplayMaterial } from '../shaders/holoReplayMaterial';
import { ensureMetricBoxUvs, getPbrMicroMaps } from '../textures/pbrMicroTextures';
import {
  createGlbHumanoidDriver,
  type GlbMappingReport,
} from './humanoidBoneDriver';
import type { CyclistRig3D } from './types';

export type GlbApparelSlot =
  | 'jersey_main'
  | 'jersey_stripe'
  | 'jersey_white'
  | 'bibs'
  | 'socks'
  | 'shoe_upper'
  | 'helmet_shell'
  | 'eyewear_lens';

export interface GlbApparelController {
  readonly slotCount: number;
  apply(apparel: ApparelCatalogItem | null): number;
}

export function classifyGlbApparelMaterial(materialName: string): GlbApparelSlot | null {
  const n = materialName.trim().toLowerCase();
  if (!n) return null;

  // Preserve organic/face/skin/hair and rigid hardware materials untouched
  if (
    n.includes('skin') ||
    n.includes('face') ||
    n.includes('lip') ||
    n.includes('hair') ||
    n.includes('sole') ||
    n.includes('boa') ||
    n.includes('cleat') ||
    n.includes('strap') ||
    n.includes('dial') ||
    n.includes('frame')
  ) {
    return null;
  }

  if (n.includes('jersey')) {
    if (
      n.includes('crimson') ||
      n.includes('red') ||
      n.includes('stripe') ||
      n.includes('accent')
    ) {
      return 'jersey_stripe';
    }
    if (
      n.includes('white') ||
      n.includes('gusset') ||
      n.includes('secondary') ||
      n.includes('band')
    ) {
      return 'jersey_white';
    }
    return 'jersey_main';
  }
  if (n.includes('bib') || n.includes('short')) return 'bibs';
  if (n.includes('sock')) return 'socks';
  if (n.includes('shoe')) return 'shoe_upper';
  if (n.includes('helmet')) {
    if (
      n.includes('dark') ||
      n.includes('accent') ||
      n.includes('pad') ||
      n.includes('vent')
    ) {
      return null;
    }
    return 'helmet_shell';
  }
  if (
    n.includes('visor') ||
    (n.includes('eyewear') && n.includes('lens')) ||
    (n.includes('sunglass') && n.includes('lens'))
  ) {
    return 'eyewear_lens';
  }
  return null;
}

export function createGlbApparelController(root: THREE.Object3D): GlbApparelController {
  const entries = new Map<
    THREE.Material,
    { mat: THREE.Material & { color: THREE.Color }; slot: GlbApparelSlot; originalColor: THREE.Color }
  >();

  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of mats) {
      if (!mat || entries.has(mat)) continue;
      if (!('color' in mat) || !(mat.color instanceof THREE.Color)) continue;
      if ('map' in mat && Boolean((mat as THREE.MeshStandardMaterial).map)) continue;
      const slot = classifyGlbApparelMaterial(mat.name);
      if (!slot) continue;
      entries.set(mat, {
        mat: mat as THREE.Material & { color: THREE.Color },
        slot,
        originalColor: mat.color.clone(),
      });
    }
  });

  return {
    get slotCount() {
      return entries.size;
    },
    apply(apparel: ApparelCatalogItem | null): number {
      if (!apparel) {
        for (const entry of entries.values()) {
          entry.mat.color.copy(entry.originalColor);
          entry.mat.needsUpdate = true;
        }
        return entries.size;
      }

      for (const entry of entries.values()) {
        let hex: number;
        switch (entry.slot) {
          case 'jersey_main':
            hex = apparel.jerseyHex;
            break;
          case 'jersey_stripe':
            hex = apparel.stripeHex;
            break;
          case 'jersey_white':
            hex = apparel.gussetHex ?? (apparel.rainbowBands ? 0xef4444 : 0xf8fafc);
            break;
          case 'bibs':
            hex = apparel.bibHex;
            break;
          case 'socks':
            hex = apparel.sockHex;
            break;
          case 'shoe_upper':
            hex = apparel.shoeHex;
            break;
          case 'helmet_shell':
            hex = apparel.helmetHex;
            break;
          case 'eyewear_lens':
            hex = apparel.visorHex;
            break;
        }
        entry.mat.color.setHex(hex);
        entry.mat.needsUpdate = true;
      }
      return entries.size;
    },
  };
}

/**
 * Upgrades non-textured `.glb` material zones with procedural micro-detail normal/roughness
 * maps, metric box UVs, and tuned IBL `envMapIntensity` while preserving existing baked
 * PBR maps (such as `Mat_Face`) and keeping live 8-zone Apparel recoloring intact (`mat.map` untouched).
 */
export function enhanceGlbMaterials(root: THREE.Object3D): number {
  const lycraMaps = getPbrMicroMaps('lycra');
  const carbonMaps = getPbrMicroMaps('carbon');
  const skinMaps = getPbrMicroMaps('skin');
  const enhanced = new Set<THREE.Material>();

  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];

    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      if (enhanced.has(mat)) continue;

      // Preserve pre-authored PBR textures (e.g., 1024×1024 Mat_Face Albedo/Normal/Roughness)
      if (mat.map || mat.normalMap) {
        mat.envMapIntensity = 0.25;
        mat.needsUpdate = true;
        enhanced.add(mat);
        continue;
      }

      const n = mat.name.trim().toLowerCase();
      if (!n) continue;

      if (
        n.includes('jersey') ||
        n.includes('bib') ||
        n.includes('short') ||
        n.includes('sock')
      ) {
        ensureMetricBoxUvs(child.geometry, 0.055);
        if (lycraMaps) {
          mat.normalMap = lycraMaps.normalMap;
          mat.normalScale.set(0.32, 0.32);
          mat.roughnessMap = lycraMaps.roughnessMap;
        }
        mat.roughness = 0.92;
        mat.metalness = 0.0;
        mat.envMapIntensity = 0.15;
      } else if (n.includes('skin')) {
        ensureMetricBoxUvs(child.geometry, 0.075);
        if (skinMaps) {
          mat.normalMap = skinMaps.normalMap;
          mat.normalScale.set(0.22, 0.22);
          mat.roughnessMap = skinMaps.roughnessMap;
        }
        mat.roughness = 0.72;
        mat.metalness = 0.0;
        mat.envMapIntensity = 0.22;
      } else if (
        n.includes('sole') ||
        n.includes('helmet_dark') ||
        n.includes('helmet_accent')
      ) {
        ensureMetricBoxUvs(child.geometry, 0.04);
        if (carbonMaps) {
          mat.normalMap = carbonMaps.normalMap;
          mat.normalScale.set(0.42, 0.42);
          mat.roughnessMap = carbonMaps.roughnessMap;
        }
        mat.roughness = 0.42;
        mat.metalness = 0.22;
        mat.envMapIntensity = 1.45;
      } else if (
        n.includes('helmet') &&
        !n.includes('dark') &&
        !n.includes('accent') &&
        !n.includes('pad') &&
        !n.includes('vent')
      ) {
        mat.roughness = 0.18;
        mat.metalness = 0.08;
        mat.envMapIntensity = 1.65;
      } else if (n.includes('shoe') && !n.includes('sole') && !n.includes('boa')) {
        mat.roughness = 0.34;
        mat.metalness = 0.06;
        mat.envMapIntensity = 0.85;
      } else if (
        n.includes('visor') ||
        ((n.includes('eyewear') || n.includes('sunglass')) && n.includes('lens'))
      ) {
        mat.roughness = 0.05;
        mat.metalness = 0.85;
        mat.envMapIntensity = 2.2;
      } else if (n.includes('boa') || n.includes('silver') || n.includes('dial')) {
        mat.roughness = 0.18;
        mat.metalness = 0.9;
        mat.envMapIntensity = 1.8;
      } else {
        continue;
      }

      mat.needsUpdate = true;
      enhanced.add(mat);
    }
  });

  return enhanced.size;
}

export interface LoadedGlbCharacter {
  root: THREE.Group;
  report: GlbMappingReport;
  headBone: THREE.Bone | null;
  apparelSlotCount?: number;
  applyApparel?: (apparel: ApparelCatalogItem | null) => number;
  update(pose: RiderPose): void;
  setStature(thighLengthM: number, shinLengthM: number): void;
  dispose(): void;
}

export interface LoadGlbCharacterOptions {
  role?: 'player' | 'ghost' | 'ambient';
  thighLengthM?: number;
  shinLengthM?: number;
  autoScale?: boolean;
  apparel?: ApparelCatalogItem | null;
}

/**
 * Dynamically imports `GLTFLoader` (code-split from the main bundle) and loads
 * a `.glb` / `.gltf` humanoid character from either a URL string or binary
 * `ArrayBuffer`, calibrating its skeleton and shape keys for live `RiderPose` driving.
 */
export async function loadGlbCharacter(
  source: string | ArrayBuffer,
  options: LoadGlbCharacterOptions = {},
): Promise<LoadedGlbCharacter> {
  const { role = 'player', thighLengthM, shinLengthM, autoScale = true, apparel } = options;
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const loader = new GLTFLoader();

  let dracoLoader: { dispose(): void } | null = null;
  if (typeof window !== 'undefined') {
    const [{ DRACOLoader }, { MeshoptDecoder }] = await Promise.all([
      import('three/examples/jsm/loaders/DRACOLoader.js'),
      import('three/examples/jsm/libs/meshopt_decoder.module.js'),
    ]);
    const dl = new DRACOLoader();
    dl.setDecoderPath('./draco/');
    loader.setDRACOLoader(dl);
    loader.setMeshoptDecoder(MeshoptDecoder);
    dracoLoader = dl;
  }

  let gltf;
  try {
    gltf =
      typeof source === 'string'
        ? await loader.loadAsync(source)
        : await loader.parseAsync(source, '');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (typeof source === 'string' && /Unexpected token\s*['"]?</i.test(msg)) {
      throw new Error(
        'This file appears to be an HTML web page rather than a binary .glb file. On GitHub, open the file and click "Download raw file".',
      );
    }
    throw err;
  } finally {
    dracoLoader?.dispose();
  }

  const root = new THREE.Group();
  root.name = 'glbCharacterRoot';
  const model = gltf.scene;
  root.add(model);

  const isHolo = role === 'ghost';
  const holoMat = isHolo ? createHoloReplayMaterial(0x0284c7, 0x67e8f9) : null;
  model.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = !isHolo;
      child.receiveShadow = !isHolo;
      if (holoMat) child.material = holoMat;
    }
  });

  if (!isHolo) {
    enhanceGlbMaterials(model);
  }
  const apparelController = isHolo ? null : createGlbApparelController(model);
  if (apparelController && apparel) {
    apparelController.apply(apparel);
  }

  const driver = createGlbHumanoidDriver(model, {
    thighLengthM,
    shinLengthM,
    autoScale,
  });

  return {
    root,
    report: driver.report,
    headBone: driver.headBone,
    apparelSlotCount: apparelController?.slotCount ?? 0,
    applyApparel(nextApparel: ApparelCatalogItem | null) {
      return apparelController ? apparelController.apply(nextApparel) : 0;
    },
    update(pose: RiderPose) {
      driver.update(pose);
    },
    setStature(nextThighM: number, nextShinM: number) {
      driver.setStature(nextThighM, nextShinM);
    },
    dispose() {
      disposeObject3D(root);
      holoMat?.dispose();
    },
  };
}

export interface ExportCyclistGlbOptions {
  includeApparel?: boolean;
}

/**
 * Dynamically imports `GLTFExporter` and `SkeletonUtils` and exports the
 * rider's canonical 21-bone bind-pose `SkinnedMesh` (`bodyTorso`) — and
 * optionally the fitted `jerseyShell` / `bibShortsShell` — as a binary `.glb`
 * ready to open and sculpt/retopologize in Blender.
 */
export async function exportCyclistRigToGlb(
  rig: CyclistRig3D,
  options: ExportCyclistGlbOptions = {},
): Promise<ArrayBuffer> {
  const { includeApparel = false } = options;
  if (!rig.body) {
    throw new Error('Cannot export GLB: rig has no procedural body group.');
  }

  const [{ GLTFExporter }, SkeletonUtils] = await Promise.all([
    import('three/examples/jsm/exporters/GLTFExporter.js'),
    import('three/examples/jsm/utils/SkeletonUtils.js'),
  ]);

  const exportGroup = new THREE.Group();
  exportGroup.name = 'VeloVistaCyclistExport';

  const bodyClone = SkeletonUtils.clone(rig.body) as THREE.Group;
  bodyClone.position.set(0, 0, 0);
  bodyClone.rotation.set(0, 0, 0);
  bodyClone.scale.set(1, 1, 1);

  // Reset cloned rig to clean unposed bind/rest posture before exporting
  const resetToBindPose = (obj: THREE.Object3D) => {
    obj.traverse((child) => {
      if (child.name === 'bodyTorsoPivot' || child.name === 'jerseyTorsoPivot' || child.name === 'shortsPelvisPivot') {
        child.position.set(0, 0, 0);
        child.rotation.set(0, 0, 0);
        child.quaternion.identity();
      }
      if (child instanceof THREE.SkinnedMesh) {
        // Re-align cloned bones to exact boneInverses rest pose
        child.skeleton.pose();
        child.skeleton.bones.forEach((b) => b.updateMatrixWorld(true));
        if (child.morphTargetInfluences) {
          child.morphTargetInfluences.fill(0);
        }
      }
      // Ensure standard materials export cleanly (avoid unserializable CanvasTexture / custom shader issues)
      if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshPhysicalMaterial) {
        const std = new THREE.MeshStandardMaterial({
          color: child.material.color.clone(),
          roughness: child.material.roughness,
          metalness: child.material.metalness,
          vertexColors: child.material.vertexColors,
          side: child.material.side,
        });
        child.material = std;
      }
    });
    obj.updateMatrixWorld(true);
  };

  resetToBindPose(bodyClone);
  exportGroup.add(bodyClone);

  if (includeApparel && rig.apparel) {
    for (const part of [rig.apparel.jersey, rig.apparel.shorts]) {
      const clone = SkeletonUtils.clone(part) as THREE.Group;
      clone.position.set(0, 0, 0);
      clone.rotation.set(0, 0, 0);
      clone.scale.set(1, 1, 1);
      resetToBindPose(clone);
      exportGroup.add(clone);
    }
  }

  exportGroup.updateMatrixWorld(true);
  const exporter = new GLTFExporter();
  const result = await exporter.parseAsync(exportGroup, { binary: true });

  // Clean up temporary cloned materials
  exportGroup.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => m.dispose());
      } else if (child.material instanceof THREE.Material) {
        child.material.dispose();
      }
    }
  });

  if (result instanceof ArrayBuffer) {
    return result;
  }
  const encoded = new TextEncoder().encode(JSON.stringify(result));
  return encoded.buffer;
}
