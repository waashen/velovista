import * as THREE from 'three';
import { resolveBikeFit } from '../../core/dynamics/bikeFitSizing';
import { disposeObject3D } from '../core/disposeObject3D';
import { createHoloReplayMaterial } from '../shaders/holoReplayMaterial';
import { createCyclistRig3D } from './createCyclistRig3D';
import { loadGlbCharacter } from './glbCharacterLoader';
import type { CreateCyclistRigOptions, CyclistRig3D } from './types';

export type LoadCustomGlbOptions = Omit<CreateCyclistRigOptions, 'role'>;

/**
 * Loads a user-provided `.glb` / `.gltf` asset:
 * - If it contains a rideable humanoid skeleton (`velovista`, `mixamo`, `blender`,
 *   or generic humanoid), attaches it to a live `createCyclistRig3D` bike so the
 *   custom character rides with full `riderPose.ts` biomechanics across all 6 postures.
 * - Otherwise (e.g., a static combined bike+rider `.glb`), gracefully falls back
 *   to a normalized whole-scene `AnimationMixer` rig.
 */
export async function loadCustomGlbRig(
  url: string,
  role: 'player' | 'ghost' = 'player',
  options: LoadCustomGlbOptions = {},
): Promise<CyclistRig3D> {
  const fit = resolveBikeFit(options.bodyFit, options.style, options.gender ?? 'male');
  const loaded = await loadGlbCharacter(url, {
    role,
    thighLengthM: fit.thighLengthM,
    shinLengthM: fit.shinLengthM,
    apparel: options.apparel,
    autoScale: true,
  });

  if (loaded.report.isRideableHumanoid) {
    const rig = createCyclistRig3D({ role, ...options });
    rig.setGlbCharacter?.(loaded, true);
    return rig;
  }

  // Fallback for static or non-humanoid combined .glb assets
  const fallbackReport = loaded.report;
  loaded.dispose();

  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const loader = new GLTFLoader();
  let dracoLoader: { dispose(): void } | null = null;
  const { MeshoptDecoder } = await import(
    'three/examples/jsm/libs/meshopt_decoder.module.js'
  );
  await MeshoptDecoder.ready;
  loader.setMeshoptDecoder(MeshoptDecoder);
  if (typeof window !== 'undefined') {
    const { DRACOLoader } = await import('three/examples/jsm/loaders/DRACOLoader.js');
    const dl = new DRACOLoader();
    loader.setDRACOLoader(dl);
    dracoLoader = dl;
  }
  let gltf;
  try {
    gltf = await loader.loadAsync(url);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/Unexpected token\s*['"]?</i.test(msg)) {
      throw new Error(
        'This file appears to be an HTML web page rather than a binary .glb file. On GitHub, open the file and click "Download raw file".',
      );
    }
    throw err;
  } finally {
    dracoLoader?.dispose();
  }

  const root = new THREE.Group();
  const model = gltf.scene;

  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const targetHeight = 1.48;
  const maxDim = Math.max(size.y, 0.01);
  const scaleFactor = targetHeight / maxDim;
  model.scale.setScalar(scaleFactor);
  model.position.set(
    -center.x * scaleFactor,
    -box.min.y * scaleFactor,
    -center.z * scaleFactor,
  );

  const holoMat = role === 'ghost' ? createHoloReplayMaterial(0x0284c7, 0x67e8f9) : null;
  model.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = role !== 'ghost';
      child.receiveShadow = role !== 'ghost';
      if (holoMat) child.material = holoMat;
    }
  });

  root.add(model);

  const headAnchor = new THREE.Object3D();
  headAnchor.position.set(0, 1.42, 0.15);
  root.add(headAnchor);

  let mixer: THREE.AnimationMixer | null = null;
  if (gltf.animations && gltf.animations.length > 0) {
    mixer = new THREE.AnimationMixer(model);
    const clip = gltf.animations[0];
    mixer.clipAction(clip).play();
  }

  return {
    root,
    headAnchor,
    getGlbReport: () => fallbackReport,
    update(dt, state) {
      if (mixer) {
        mixer.timeScale = state.cadenceRpm > 5 ? Math.max(0.25, state.cadenceRpm / 85) : 0;
        mixer.update(dt);
      }
      if (holoMat) {
        holoMat.uniforms.uTime.value = state.elapsedTime;
        holoMat.uniforms.uDrafting.value = state.drafting ? 1 : 0;
      }
      root.rotation.z = state.leanRad;
    },
    dispose() {
      mixer?.stopAllAction();
      disposeObject3D(root);
      holoMat?.dispose();
    },
  };
}
