import * as THREE from 'three';
import type { RiderPose } from '../../core/dynamics/riderPose';
import { disposeObject3D } from '../core/disposeObject3D';
import { createHoloReplayMaterial } from '../shaders/holoReplayMaterial';
import {
  createGlbHumanoidDriver,
  type GlbMappingReport,
} from './humanoidBoneDriver';
import type { CyclistRig3D } from './types';

export interface LoadedGlbCharacter {
  root: THREE.Group;
  report: GlbMappingReport;
  headBone: THREE.Bone | null;
  update(pose: RiderPose): void;
  setStature(thighLengthM: number, shinLengthM: number): void;
  dispose(): void;
}

export interface LoadGlbCharacterOptions {
  role?: 'player' | 'ghost' | 'ambient';
  thighLengthM?: number;
  shinLengthM?: number;
  autoScale?: boolean;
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
  const { role = 'player', thighLengthM, shinLengthM, autoScale = true } = options;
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

  const driver = createGlbHumanoidDriver(model, {
    thighLengthM,
    shinLengthM,
    autoScale,
  });

  return {
    root,
    report: driver.report,
    headBone: driver.headBone,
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
