import * as THREE from 'three';
import { disposeObject3D } from '../core/disposeObject3D';
import { createHoloReplayMaterial } from '../shaders/holoReplayMaterial';
import type { CyclistRig3D } from './types';

/**
 * Dynamically imports GLTFLoader (code-split from the main bundle) and loads
 * a user-provided .GLB / .GLTF model normalized to 1.48m height standing on y = 0.
 */
export async function loadCustomGlbRig(
  url: string,
  role: 'player' | 'ghost' = 'player',
): Promise<CyclistRig3D> {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);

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
