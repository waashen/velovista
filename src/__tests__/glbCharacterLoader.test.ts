import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createRiderPoseBlendState, solveRiderPose } from '../core/dynamics/riderPose';
import { APPAREL_CATALOG } from '../data/garageCatalog';
import { resolveRiderStyle } from '../data/riderStyles';
import { createCyclistRig3D } from '../engine3d/cyclist/createCyclistRig3D';
import {
  classifyGlbApparelMaterial,
  createGlbApparelController,
  enhanceGlbMaterials,
  exportCyclistRigToGlb,
  loadGlbCharacter,
} from '../engine3d/cyclist/glbCharacterLoader';
import { ensureMetricBoxUvs } from '../engine3d/textures/pbrMicroTextures';
import {
  createGlbHumanoidDriver,
  mapHumanoidBones,
} from '../engine3d/cyclist/humanoidBoneDriver';

const BB = { x: 0, y: 0.268, z: -0.08 };
const ALL_POSTURES = ['cruise', 'climb', 'climb-stand', 'sprint', 'tuck', 'offbike'] as const;

function buildSyntheticBoneHierarchy(names: Array<{ name: string; parent?: string; pos: [number, number, number] }>) {
  const root = new THREE.Group();
  const byName = new Map<string, THREE.Bone>();
  const bones: THREE.Bone[] = [];

  for (const spec of names) {
    const b = new THREE.Bone();
    b.name = spec.name;
    b.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    if (spec.parent && byName.has(spec.parent)) {
      byName.get(spec.parent)!.add(b);
    } else {
      root.add(b);
    }
    byName.set(spec.name, b);
    bones.push(b);
  }

  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const geo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  // Add named morph targets to test posture/muscle corrective shape-key driving
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const delta1 = new Float32Array(posAttr.array.length);
  const delta2 = new Float32Array(posAttr.array.length);
  delta1[0] = 0.01;
  delta2[1] = 0.01;
  geo.morphAttributes.position = [
    new THREE.Float32BufferAttribute(delta1, 3),
    new THREE.Float32BufferAttribute(delta2, 3),
  ];
  const skinIdx = new Uint16Array(posAttr.count * 4);
  const skinWt = new Float32Array(posAttr.count * 4);
  for (let i = 0; i < posAttr.count; i++) skinWt[i * 4] = 1;
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWt, 4));

  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
  mesh.morphTargetDictionary = { sprint_corrective: 0, quad_r: 1 };
  mesh.morphTargetInfluences = [0, 0];
  mesh.bind(skeleton);
  root.add(mesh);

  return { root, bones, byName, mesh };
}

function buildMixamoTPoseRig() {
  return buildSyntheticBoneHierarchy([
    { name: 'mixamorig:Hips', pos: [0, 1.0, 0] },
    { name: 'mixamorig:Spine', parent: 'mixamorig:Hips', pos: [0, 0.12, 0] },
    { name: 'mixamorig:Spine2', parent: 'mixamorig:Spine', pos: [0, 0.25, 0] },
    { name: 'mixamorig:Neck', parent: 'mixamorig:Spine2', pos: [0, 0.16, 0] },
    { name: 'mixamorig:Head', parent: 'mixamorig:Neck', pos: [0, 0.1, 0] },
    { name: 'mixamorig:RightShoulder', parent: 'mixamorig:Spine2', pos: [-0.05, 0.12, 0] },
    { name: 'mixamorig:RightArm', parent: 'mixamorig:RightShoulder', pos: [-0.14, 0, 0] },
    { name: 'mixamorig:RightForeArm', parent: 'mixamorig:RightArm', pos: [-0.28, 0, 0] },
    { name: 'mixamorig:RightHand', parent: 'mixamorig:RightForeArm', pos: [-0.24, 0, 0] },
    { name: 'mixamorig:LeftShoulder', parent: 'mixamorig:Spine2', pos: [0.05, 0.12, 0] },
    { name: 'mixamorig:LeftArm', parent: 'mixamorig:LeftShoulder', pos: [0.14, 0, 0] },
    { name: 'mixamorig:LeftForeArm', parent: 'mixamorig:LeftArm', pos: [0.28, 0, 0] },
    { name: 'mixamorig:LeftHand', parent: 'mixamorig:LeftForeArm', pos: [0.24, 0, 0] },
    { name: 'mixamorig:RightUpLeg', parent: 'mixamorig:Hips', pos: [-0.09, 0, 0] },
    { name: 'mixamorig:RightLeg', parent: 'mixamorig:RightUpLeg', pos: [0, -0.45, 0] },
    { name: 'mixamorig:RightFoot', parent: 'mixamorig:RightLeg', pos: [0, -0.42, 0] },
    { name: 'mixamorig:LeftUpLeg', parent: 'mixamorig:Hips', pos: [0.09, 0, 0] },
    { name: 'mixamorig:LeftLeg', parent: 'mixamorig:LeftUpLeg', pos: [0, -0.45, 0] },
    { name: 'mixamorig:LeftFoot', parent: 'mixamorig:LeftLeg', pos: [0, -0.42, 0] },
  ]);
}

describe('GLB humanoid character loader, retargeting & exporter', () => {
  it('maps bones across VeloVista, Mixamo, Blender/Rigify, and unrigged meshes', () => {
    // 1. VeloVista canonical 21-bone rig
    const rig = createCyclistRig3D({ role: 'player' });
    const vvMap = mapHumanoidBones(rig.body!);
    expect(vvMap.convention).toBe('velovista');
    expect(vvMap.skinnedMeshCount).toBe(1);
    expect(vvMap.totalBones).toBe(21);
    expect(vvMap.bones.pelvis?.name).toBe('bodySpinePelvis');
    expect(vvMap.bones.hipR?.name).toBe('bodyHipR');
    expect(vvMap.bones.handL?.name).toBe('bodyHandL');
    rig.dispose();

    // 2. Mixamo T-pose rig
    const mixamo = buildMixamoTPoseRig();
    const mxMap = mapHumanoidBones(mixamo.root);
    expect(mxMap.convention).toBe('mixamo');
    expect(mxMap.bones.pelvis?.name).toBe('mixamorig:Hips');
    expect(mxMap.bones.hipR?.name).toBe('mixamorig:RightUpLeg');
    expect(mxMap.bones.kneeL?.name).toBe('mixamorig:LeftLeg');
    expect(mxMap.bones.upperArmR?.name).toBe('mixamorig:RightArm');
    expect(mxMap.bones.elbowL?.name).toBe('mixamorig:LeftForeArm');
    expect(mxMap.bones.head?.name).toBe('mixamorig:Head');

    // 3. Blender / Rigify naming convention
    const blender = buildSyntheticBoneHierarchy([
      { name: 'DEF-pelvis', pos: [0, 1, 0] },
      { name: 'DEF-spine_01', parent: 'DEF-pelvis', pos: [0, 0.12, 0] },
      { name: 'DEF-spine_02', parent: 'DEF-spine_01', pos: [0, 0.25, 0] },
      { name: 'DEF-neck', parent: 'DEF-spine_02', pos: [0, 0.15, 0] },
      { name: 'DEF-head', parent: 'DEF-neck', pos: [0, 0.1, 0] },
      { name: 'DEF-upper_arm.R', parent: 'DEF-spine_02', pos: [-0.18, 0.12, 0] },
      { name: 'DEF-forearm.R', parent: 'DEF-upper_arm.R', pos: [-0.26, 0, 0] },
      { name: 'DEF-upper_arm.L', parent: 'DEF-spine_02', pos: [0.18, 0.12, 0] },
      { name: 'DEF-forearm.L', parent: 'DEF-upper_arm.L', pos: [0.26, 0, 0] },
      { name: 'DEF-thigh.R', parent: 'DEF-pelvis', pos: [-0.09, 0, 0] },
      { name: 'DEF-shin.R', parent: 'DEF-thigh.R', pos: [0, -0.4, 0] },
      { name: 'DEF-foot.R', parent: 'DEF-shin.R', pos: [0, -0.39, 0] },
      { name: 'DEF-thigh.L', parent: 'DEF-pelvis', pos: [0.09, 0, 0] },
      { name: 'DEF-shin.L', parent: 'DEF-thigh.L', pos: [0, -0.4, 0] },
      { name: 'DEF-foot.L', parent: 'DEF-shin.L', pos: [0, -0.39, 0] },
    ]);
    const blMap = mapHumanoidBones(blender.root);
    expect(blMap.convention).toBe('blender');
    expect(blMap.bones.thoracic?.name).toBe('DEF-spine_02');
    expect(blMap.bones.upperArmR?.name).toBe('DEF-upper_arm.R');
    expect(blMap.bones.hipL?.name).toBe('DEF-thigh.L');
    expect(blMap.bones.kneeL?.name).toBe('DEF-shin.L');
    expect(blMap.bones.ankleL?.name).toBe('DEF-foot.L');

    // 4. Unrigged plain mesh
    const plain = new THREE.Group();
    plain.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
    const unMap = mapHumanoidBones(plain);
    expect(unMap.convention).toBe('unrigged');
    expect(unMap.totalBones).toBe(0);
  });

  it('retargets a synthetic Mixamo T-pose humanoid rig across all 6 postures and drives shape keys', () => {
    const mixamo = buildMixamoTPoseRig();
    const style = resolveRiderStyle('power-climber');
    const driver = createGlbHumanoidDriver(mixamo.root, {
      thighLengthM: style.thighLengthM,
      shinLengthM: style.shinLengthM,
      autoScale: true,
    });

    expect(driver.report.convention).toBe('mixamo');
    expect(driver.report.isRideableHumanoid).toBe(true);
    expect(driver.report.scaleFactor).toBeCloseTo((style.thighLengthM + style.shinLengthM) / 0.87, 3);
    expect(driver.report.morphTargetNames).toContain('sprint_corrective');
    expect(driver.report.morphTargetNames).toContain('quad_r');

    const pelvisWorld = new THREE.Vector3();
    const hipRotByPosture = new Map<string, number>();

    for (const posture of ALL_POSTURES) {
      const pose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
        crankAngle: Math.PI / 2,
        cadenceRpm: posture === 'tuck' || posture === 'offbike' ? 0 : 90,
        powerW: posture === 'sprint' ? 780 : posture === 'climb-stand' ? 350 : 200,
        ftpW: 220,
        gradePct: posture === 'tuck' ? -8 : posture === 'climb-stand' ? 10 : 0,
        leanRad: 0,
        elapsedTime: 0.5,
        posture,
        bbPosition: BB,
        style,
      });

      driver.update(pose);
      mixamo.root.updateMatrixWorld(true);

      // Pelvis tracks pose.torsoPos precisely after auto-scaling
      mixamo.byName.get('mixamorig:Hips')!.getWorldPosition(pelvisWorld);
      expect(pelvisWorld.distanceTo(new THREE.Vector3(pose.torsoPos.x, pose.torsoPos.y, pose.torsoPos.z))).toBeLessThan(0.002);

      // Every bone transform stays finite
      for (const b of mixamo.bones) {
        expect(Number.isFinite(b.quaternion.x)).toBe(true);
        expect(Number.isFinite(b.quaternion.y)).toBe(true);
        expect(Number.isFinite(b.quaternion.z)).toBe(true);
        expect(Number.isFinite(b.quaternion.w)).toBe(true);
      }

      hipRotByPosture.set(posture, mixamo.byName.get('mixamorig:RightUpLeg')!.quaternion.x);

      if (posture === 'sprint') {
        expect(mixamo.mesh.morphTargetInfluences![0]).toBeGreaterThan(0.8);
      }
      if (posture === 'cruise') {
        expect(mixamo.mesh.morphTargetInfluences![1]).toBeGreaterThan(0.5);
      }
    }

    expect(hipRotByPosture.get('cruise')).not.toBeCloseTo(hipRotByPosture.get('offbike')!, 2);
  });

  it('stays locked in riderGroup space under turntable spin/world offset, auto-flips -Z models, and leans upright T-pose spines forward', () => {
    const style = resolveRiderStyle('power-climber');

    // 1. Turntable spin + road world translation invariance
    const worldRig = new THREE.Group();
    worldRig.position.set(42, 3, -120);
    worldRig.rotation.y = 1.7;
    const riderGroup = new THREE.Group();
    worldRig.add(riderGroup);

    const mixamo = buildMixamoTPoseRig();
    riderGroup.add(mixamo.root);
    const driver = createGlbHumanoidDriver(mixamo.root, {
      thighLengthM: style.thighLengthM,
      shinLengthM: style.shinLengthM,
      autoScale: true,
    });
    expect(driver.report.flippedFacing).toBe(false);

    const pelvisWorld = new THREE.Vector3();
    const neckWorld = new THREE.Vector3();
    for (const posture of ALL_POSTURES) {
      const pose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
        crankAngle: Math.PI / 2,
        cadenceRpm: posture === 'tuck' || posture === 'offbike' ? 0 : 90,
        powerW: posture === 'sprint' ? 780 : posture === 'climb-stand' ? 350 : 200,
        ftpW: 220,
        gradePct: posture === 'tuck' ? -8 : posture === 'climb-stand' ? 10 : 0,
        leanRad: 0,
        elapsedTime: 0.5,
        posture,
        bbPosition: BB,
        style,
      });

      driver.update(pose);
      worldRig.updateMatrixWorld(true);

      mixamo.byName.get('mixamorig:Hips')!.getWorldPosition(pelvisWorld);
      riderGroup.worldToLocal(pelvisWorld);
      expect(
        pelvisWorld.distanceTo(new THREE.Vector3(pose.torsoPos.x, pose.torsoPos.y, pose.torsoPos.z)),
        `${posture} pelvis drift under turntable spin`,
      ).toBeLessThan(0.002);

      // Upright T-pose character must lean strictly forward (+Z) in cruise & sprint, and stand tall offbike
      mixamo.byName.get('mixamorig:Neck')!.getWorldPosition(neckWorld);
      riderGroup.worldToLocal(neckWorld);
      if (posture === 'cruise' || posture === 'sprint') {
        expect(neckWorld.z - pelvisWorld.z, `${posture} neck should lean forward of hips`).toBeGreaterThan(0.2);
      } else if (posture === 'offbike') {
        expect(neckWorld.y - pelvisWorld.y, 'offbike neck should sit tall above hips').toBeGreaterThan(0.35);
      }
    }

    // 2. -Z-facing Mixamo rig (Soldier.glb convention: hipL.x < hipR.x) auto-flips to +Z
    const negZ = buildSyntheticBoneHierarchy([
      { name: 'mixamorig:Hips', pos: [0, 1.0, 0] },
      { name: 'mixamorig:Spine', parent: 'mixamorig:Hips', pos: [0, 0.12, 0] },
      { name: 'mixamorig:Spine2', parent: 'mixamorig:Spine', pos: [0, 0.25, 0] },
      { name: 'mixamorig:Neck', parent: 'mixamorig:Spine2', pos: [0, 0.16, 0] },
      { name: 'mixamorig:Head', parent: 'mixamorig:Neck', pos: [0, 0.1, 0] },
      { name: 'mixamorig:RightShoulder', parent: 'mixamorig:Spine2', pos: [0.05, 0.12, 0] },
      { name: 'mixamorig:RightArm', parent: 'mixamorig:RightShoulder', pos: [0.14, 0, 0] },
      { name: 'mixamorig:RightForeArm', parent: 'mixamorig:RightArm', pos: [0.28, 0, 0] },
      { name: 'mixamorig:LeftShoulder', parent: 'mixamorig:Spine2', pos: [-0.05, 0.12, 0] },
      { name: 'mixamorig:LeftArm', parent: 'mixamorig:LeftShoulder', pos: [-0.14, 0, 0] },
      { name: 'mixamorig:LeftForeArm', parent: 'mixamorig:LeftArm', pos: [-0.28, 0, 0] },
      { name: 'mixamorig:RightUpLeg', parent: 'mixamorig:Hips', pos: [0.09, 0, 0] },
      { name: 'mixamorig:RightLeg', parent: 'mixamorig:RightUpLeg', pos: [0, -0.45, 0] },
      { name: 'mixamorig:RightFoot', parent: 'mixamorig:RightLeg', pos: [0, -0.42, 0] },
      { name: 'mixamorig:LeftUpLeg', parent: 'mixamorig:Hips', pos: [-0.09, 0, 0] },
      { name: 'mixamorig:LeftLeg', parent: 'mixamorig:LeftUpLeg', pos: [0, -0.45, 0] },
      { name: 'mixamorig:LeftFoot', parent: 'mixamorig:LeftLeg', pos: [0, -0.42, 0] },
    ]);
    const negZDriver = createGlbHumanoidDriver(negZ.root, {
      thighLengthM: style.thighLengthM,
      shinLengthM: style.shinLengthM,
      autoScale: true,
    });
    expect(negZDriver.report.flippedFacing).toBe(true);
    const pL = new THREE.Vector3();
    const pR = new THREE.Vector3();
    negZ.byName.get('mixamorig:LeftUpLeg')!.getWorldPosition(pL);
    negZ.byName.get('mixamorig:RightUpLeg')!.getWorldPosition(pR);
    expect(pL.x).toBeGreaterThan(pR.x);

    for (const posture of ['cruise', 'sprint', 'offbike'] as const) {
      const pose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
        crankAngle: Math.PI / 2,
        cadenceRpm: posture === 'offbike' ? 0 : 90,
        powerW: posture === 'sprint' ? 780 : 200,
        ftpW: 220,
        gradePct: 0,
        leanRad: 0,
        elapsedTime: 0.5,
        posture,
        bbPosition: BB,
        style,
      });
      negZDriver.update(pose);
      negZ.root.updateMatrixWorld(true);
      negZ.byName.get('mixamorig:Hips')!.getWorldPosition(pelvisWorld);
      expect(pelvisWorld.distanceTo(new THREE.Vector3(pose.torsoPos.x, pose.torsoPos.y, pose.torsoPos.z))).toBeLessThan(0.002);
    }
  });

  it('round-trips a full 21-bone binary .glb export -> load -> retargeted attach across all 6 postures', async () => {
    // Minimal FileReader polyfill for Three.js GLTFExporter under Node test runner
    const prevFileReader = (globalThis as { FileReader?: unknown }).FileReader;
    if (typeof prevFileReader === 'undefined') {
      class NodeFileReader {
        result: ArrayBuffer | string | null = null;
        onloadend: (() => void) | null = null;
        onerror: ((err: unknown) => void) | null = null;
        readAsArrayBuffer(blob: Blob) {
          blob
            .arrayBuffer()
            .then((buf) => {
              this.result = buf;
              this.onloadend?.();
            })
            .catch((err) => this.onerror?.(err));
        }
        readAsDataURL(blob: Blob) {
          blob
            .arrayBuffer()
            .then((buf) => {
              const bytes = new Uint8Array(buf);
              let bin = '';
              for (let i = 0; i < bytes.length; i++) {
                bin += String.fromCharCode(bytes[i]);
              }
              this.result = `data:${blob.type || 'application/octet-stream'};base64,${btoa(bin)}`;
              this.onloadend?.();
            })
            .catch((err) => this.onerror?.(err));
        }
      }
      (globalThis as { FileReader?: unknown }).FileReader = NodeFileReader;
    }

    try {
      const rig = createCyclistRig3D({ role: 'player' });
      const glbBuffer = await exportCyclistRigToGlb(rig, { includeApparel: false });

      // Verify valid binary glTF 2.0 header ("glTF" = 0x46546c67)
      expect(glbBuffer.byteLength).toBeGreaterThan(10000);
      const view = new DataView(glbBuffer);
      expect(view.getUint32(0, true)).toBe(0x46546c67);
      expect(view.getUint32(4, true)).toBe(2);

      const loaded = await loadGlbCharacter(glbBuffer, { role: 'player' });
      expect(loaded.report.convention).toBe('velovista');
      expect(loaded.report.matchedSlots).toHaveLength(21);
      expect(loaded.report.missingSlots).toHaveLength(0);
      expect(loaded.report.isRideableHumanoid).toBe(true);
      expect(loaded.headBone).toBeInstanceOf(THREE.Bone);

      rig.setGlbCharacter!(loaded, true);
      expect(rig.body!.visible).toBe(false);
      expect(rig.apparel!.root.visible).toBe(false);
      expect(rig.getGlbReport!()?.convention).toBe('velovista');

      for (const posture of ALL_POSTURES) {
        rig.update(1.0, {
          crankAngle: Math.PI / 2,
          wheelAngle: 0,
          cadenceRpm: posture === 'tuck' || posture === 'offbike' ? 0 : 90,
          powerW: posture === 'sprint' ? 780 : 200,
          ftpW: 220,
          gradePct: posture === 'tuck' ? -8 : posture === 'climb-stand' ? 10 : 0,
          leanRad: 0,
          drafting: false,
          elapsedTime: 0.5,
          posture,
        });
        rig.root.updateMatrixWorld(true);
        loaded.root.traverse((obj) => {
          expect(Number.isFinite(obj.position.x)).toBe(true);
          expect(Number.isFinite(obj.quaternion.w)).toBe(true);
        });
      }

      rig.dispose();
    } finally {
      if (typeof prevFileReader === 'undefined') {
        delete (globalThis as { FileReader?: unknown }).FileReader;
      }
    }
  });

  it('preserves Mixamo Armature non-Bone parent transform (scale 0.01, rotation.x +PI/2) like Michelle.glb', () => {
    const style = resolveRiderStyle('power-climber');
    const model = new THREE.Group();
    model.name = 'MichelleRoot';

    // Non-Bone Armature node scaled 0.01 and rotated +90 deg X (standard Mixamo FBX->GLB export)
    const armature = new THREE.Group();
    armature.name = 'Armature';
    armature.rotation.x = Math.PI / 2;
    armature.scale.setScalar(0.01);
    model.add(armature);

    const byName = new Map<string, THREE.Bone>();
    const bones: THREE.Bone[] = [];
    const addBone = (name: string, parent: THREE.Object3D, x: number, y: number, z: number) => {
      const b = new THREE.Bone();
      b.name = name;
      b.position.set(x, y, z);
      parent.add(b);
      byName.set(name, b);
      bones.push(b);
      return b;
    };

    // With Armature rotation.x = +PI/2: local (x, y, z) -> world (x, -z, y) * 0.01
    // So local (0, 0, -100) sits at world (0, +1.00, 0)!
    const hips = addBone('mixamorigHips', armature, 0, 0, -100);
    const spine = addBone('mixamorigSpine', hips, 0, 0, -12);
    const spine2 = addBone('mixamorigSpine2', spine, 0, 0, -25);
    const neck = addBone('mixamorigNeck', spine2, 0, 0, -16);
    addBone('mixamorigHead', neck, 0, 0, -10);

    const shR = addBone('mixamorigRightShoulder', spine2, -5, 0, -12);
    const armR = addBone('mixamorigRightArm', shR, -14, 0, 0);
    const foreR = addBone('mixamorigRightForeArm', armR, -26, 0, 0);
    const handR = addBone('mixamorigRightHand', foreR, -24, 0, 0);

    const shL = addBone('mixamorigLeftShoulder', spine2, 5, 0, -12);
    const armL = addBone('mixamorigLeftArm', shL, 14, 0, 0);
    const foreL = addBone('mixamorigLeftForeArm', armL, 26, 0, 0);
    const handL = addBone('mixamorigLeftHand', foreL, 24, 0, 0);

    // Realistic Mixamo offset: UpLeg hip sockets sit 8 cm BELOW mixamorigHips!
    const hipR = addBone('mixamorigRightUpLeg', hips, -9, 0, 8);
    const kneeR = addBone('mixamorigRightLeg', hipR, 0, 0, 45);
    const footR = addBone('mixamorigRightFoot', kneeR, 0, 0, 42);

    const hipL = addBone('mixamorigLeftUpLeg', hips, 9, 0, 8);
    const kneeL = addBone('mixamorigLeftLeg', hipL, 0, 0, 45);
    const footL = addBone('mixamorigLeftFoot', kneeL, 0, 0, 42);

    model.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    const geo = new THREE.BoxGeometry(10, 10, 10);
    const count = geo.attributes.position.count;
    const si = new Uint16Array(count * 4);
    const sw = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) sw[i * 4] = 1;
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
    mesh.bind(skeleton);
    armature.add(mesh);

    const driver = createGlbHumanoidDriver(model, {
      thighLengthM: style.thighLengthM,
      shinLengthM: style.shinLengthM,
      autoScale: true,
    });

    // Must measure true ~0.87m leg length (NOT 87m!), so scaleFactor ~= 0.79 / 0.87 = 0.908
    expect(driver.report.convention).toBe('mixamo');
    expect(driver.report.isRideableHumanoid).toBe(true);
    expect(driver.report.scaleFactor).toBeCloseTo((style.thighLengthM + style.shinLengthM) / 0.87, 3);
    expect(driver.report.flippedFacing).toBe(false);

    const pH = new THREE.Vector3();
    const pHL = new THREE.Vector3();
    const pMidHip = new THREE.Vector3();
    const pK = new THREE.Vector3();
    const pF = new THREE.Vector3();
    const pFL = new THREE.Vector3();
    const pN = new THREE.Vector3();
    const pHandR = new THREE.Vector3();
    const pHandL = new THREE.Vector3();

    for (const posture of ['cruise', 'sprint', 'offbike'] as const) {
      const pose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
        crankAngle: Math.PI / 2,
        cadenceRpm: posture === 'offbike' ? 0 : 90,
        powerW: posture === 'sprint' ? 780 : 200,
        ftpW: 220,
        gradePct: 0,
        leanRad: 0,
        elapsedTime: 0.5,
        posture,
        bbPosition: BB,
        style,
      });
      driver.update(pose);
      model.updateMatrixWorld(true);

      hipR.getWorldPosition(pH);
      hipL.getWorldPosition(pHL);
      pMidHip.lerpVectors(pH, pHL, 0.5);
      kneeR.getWorldPosition(pK);
      footR.getWorldPosition(pF);
      footL.getWorldPosition(pFL);
      neck.getWorldPosition(pN);
      handR.getWorldPosition(pHandR);
      handL.getWorldPosition(pHandL);

      // Leg length stays ~0.79 m (NOT blown up 100x!)
      expect(pH.distanceTo(pK) + pK.distanceTo(pF)).toBeCloseTo(
        style.thighLengthM + style.shinLengthM,
        2,
      );

      // Mid-HJC (true hip socket midpoint, NOT elevated mixamorigHips!) locks onto saddle/torsoPos
      expect(
        pMidHip.distanceTo(new THREE.Vector3(pose.torsoPos.x, pose.torsoPos.y, pose.torsoPos.z)),
        `${posture} Mid-HJC saddle contact`,
      ).toBeLessThan(0.002);

      // Live 2-bone IK centers the external palm onto pose.arms[i].handPos (bar/hood/drop center)
      // and locks feet onto pedal targets
      const handTol = posture === 'offbike' ? 0.025 : 0.022;
      const calcEstPalm = (pWrist: THREE.Vector3, handRot: { x: number; y: number; z: number }) => {
        if (posture === 'offbike') return pWrist.clone();
        const e = new THREE.Euler(handRot.x, handRot.y, handRot.z, 'XYZ');
        const fwd = new THREE.Vector3(0, 0, 1).applyEuler(e).normalize();
        const up = new THREE.Vector3(0, 1, 0).applyEuler(e);
        up.addScaledVector(fwd, -up.dot(fwd)).normalize();
        return pWrist.clone().addScaledVector(fwd, 0.045).addScaledVector(up, -0.018);
      };
      const targetHandR = posture === 'offbike' ? pose.arms[0].wristPos : pose.arms[0].handPos;
      const targetHandL = posture === 'offbike' ? pose.arms[1].wristPos : pose.arms[1].handPos;
      expect(
        calcEstPalm(pHandR, pose.arms[0].handRot).distanceTo(
          new THREE.Vector3(targetHandR.x, targetHandR.y, targetHandR.z),
        ),
        `${posture} right palm contact`,
      ).toBeLessThan(handTol);
      expect(
        calcEstPalm(pHandL, pose.arms[1].handRot).distanceTo(
          new THREE.Vector3(targetHandL.x, targetHandL.y, targetHandL.z),
        ),
        `${posture} left palm contact`,
      ).toBeLessThan(handTol);
      expect(
        pF.distanceTo(new THREE.Vector3(pose.legs[0].anklePos.x, pose.legs[0].anklePos.y, pose.legs[0].anklePos.z)),
        `${posture} right foot contact`,
      ).toBeLessThan(0.015);
      expect(
        pFL.distanceTo(new THREE.Vector3(pose.legs[1].anklePos.x, pose.legs[1].anklePos.y, pose.legs[1].anklePos.z)),
        `${posture} left foot contact`,
      ).toBeLessThan(0.015);

      if (posture === 'cruise' || posture === 'sprint') {
        expect(pN.z - pMidHip.z).toBeGreaterThan(0.2);
      } else {
        expect(pN.y - pMidHip.y).toBeGreaterThan(0.35);
      }
    }
  });

  it('auto-leans short-torso/short-arm Mixamo rigs to reach bars, aligns palms forward, and curls fingers palm-down', () => {
    const style = resolveRiderStyle('power-climber');
    const model = new THREE.Group();
    model.name = 'ShortArmMixamo';

    const armature = new THREE.Group();
    armature.name = 'Armature';
    armature.rotation.x = Math.PI / 2;
    armature.scale.setScalar(0.01);
    model.add(armature);

    const bones: THREE.Bone[] = [];
    const addBone = (name: string, parent: THREE.Object3D, x: number, y: number, z: number) => {
      const b = new THREE.Bone();
      b.name = name;
      b.position.set(x, y, z);
      parent.add(b);
      bones.push(b);
      return b;
    };

    // Short torso (8 cm shorter: -10 - 19 = -29 instead of -37) & short arms (4 cm shorter: -24 - 20 = -44 instead of -48)
    const hips = addBone('mixamorigHips', armature, 0, 0, -100);
    const spine = addBone('mixamorigSpine', hips, 0, 0, -10);
    const spine2 = addBone('mixamorigSpine2', spine, 0, 0, -19);
    const neck = addBone('mixamorigNeck', spine2, 0, 0, -14);
    addBone('mixamorigHead', neck, 0, 0, -10);

    // Right arm + fingers (T-pose pointing along -X, thumb anterior along +Z -> local -Y under +PI/2 X)
    // Note: Armature rotation.x = +PI/2 maps local (x, y, z) -> world (x, -z, y) * 0.01
    // So world +Z (anterior) is local +Y; world -Y (down) is local +Z.
    const shR = addBone('mixamorigRightShoulder', spine2, -5, 0, -10);
    const armR = addBone('mixamorigRightArm', shR, -13, 0, 0);
    const foreR = addBone('mixamorigRightForeArm', armR, -24, 0, 0);
    const handR = addBone('mixamorigRightHand', foreR, -20, 0, 0);
    const rIndex1 = addBone('mixamorigRightHandIndex1', handR, -8, 1.5, 0);
    const rIndex2 = addBone('mixamorigRightHandIndex2', rIndex1, -3.5, 0, 0);
    const rMiddle1 = addBone('mixamorigRightHandMiddle1', handR, -8.5, 0, 0);
    addBone('mixamorigRightHandMiddle2', rMiddle1, -4, 0, 0);
    const rThumb1 = addBone('mixamorigRightHandThumb1', handR, -4, 3.5, 0);
    addBone('mixamorigRightHandThumb2', rThumb1, -3, 1.5, 0);

    // Left arm + fingers (T-pose pointing along +X)
    const shL = addBone('mixamorigLeftShoulder', spine2, 5, 0, -10);
    const armL = addBone('mixamorigLeftArm', shL, 13, 0, 0);
    const foreL = addBone('mixamorigLeftForeArm', armL, 24, 0, 0);
    const handL = addBone('mixamorigLeftHand', foreL, 20, 0, 0);
    const lIndex1 = addBone('mixamorigLeftHandIndex1', handL, 8, 1.5, 0);
    const lIndex2 = addBone('mixamorigLeftHandIndex2', lIndex1, 3.5, 0, 0);

    // Legs (with realistic 8 cm Hips->UpLeg offset)
    const hipR = addBone('mixamorigRightUpLeg', hips, -9, 0, 8);
    const kneeR = addBone('mixamorigRightLeg', hipR, 0, 0, 45);
    addBone('mixamorigRightFoot', kneeR, 0, 0, 42);

    const hipL = addBone('mixamorigLeftUpLeg', hips, 9, 0, 8);
    const kneeL = addBone('mixamorigLeftLeg', hipL, 0, 0, 45);
    addBone('mixamorigLeftFoot', kneeL, 0, 0, 42);

    model.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    const geo = new THREE.BoxGeometry(10, 10, 10);
    const count = geo.attributes.position.count;
    const si = new Uint16Array(count * 4);
    const sw = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) sw[i * 4] = 1;
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
    mesh.bind(skeleton);
    armature.add(mesh);

    const driver = createGlbHumanoidDriver(model, {
      thighLengthM: style.thighLengthM,
      shinLengthM: style.shinLengthM,
      autoScale: true,
    });

    expect(driver.report.convention).toBe('mixamo');
    expect(driver.report.fingerBoneCount).toBeGreaterThanOrEqual(8);

    const pHR = new THREE.Vector3();
    const pHL = new THREE.Vector3();
    const pMidHip = new THREE.Vector3();
    const pHandR = new THREE.Vector3();
    const pHandL = new THREE.Vector3();
    const pM1 = new THREE.Vector3();
    const pRI1 = new THREE.Vector3();
    const pRI2 = new THREE.Vector3();
    const pLI1 = new THREE.Vector3();
    const pLI2 = new THREE.Vector3();
    const vHandFwd = new THREE.Vector3();
    const vPalmDown = new THREE.Vector3();
    const eHand = new THREE.Euler(0, 0, 0, 'XYZ');

    const curlByPosture = new Map<string, number>();

    for (const posture of ['cruise', 'sprint', 'tuck', 'offbike'] as const) {
      const pose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
        crankAngle: Math.PI / 2,
        cadenceRpm: posture === 'tuck' || posture === 'offbike' ? 0 : 90,
        powerW: posture === 'sprint' ? 780 : 200,
        ftpW: 220,
        gradePct: posture === 'tuck' ? -8 : 0,
        leanRad: 0,
        elapsedTime: 0.5,
        posture,
        bbPosition: BB,
        style,
      });

      driver.update(pose);
      model.updateMatrixWorld(true);

      hipR.getWorldPosition(pHR);
      hipL.getWorldPosition(pHL);
      pMidHip.lerpVectors(pHR, pHL, 0.5);
      handR.getWorldPosition(pHandR);
      handL.getWorldPosition(pHandL);
      rMiddle1.getWorldPosition(pM1);
      rIndex1.getWorldPosition(pRI1);
      rIndex2.getWorldPosition(pRI2);
      lIndex1.getWorldPosition(pLI1);
      lIndex2.getWorldPosition(pLI2);

      // Finite transforms across all bones (including fingers)
      for (const b of bones) {
        expect(Number.isFinite(b.quaternion.x)).toBe(true);
        expect(Number.isFinite(b.quaternion.y)).toBe(true);
        expect(Number.isFinite(b.quaternion.z)).toBe(true);
        expect(Number.isFinite(b.quaternion.w)).toBe(true);
      }

      // Mid-HJC stays anchored onto saddle / torsoPos (< 2 mm)
      expect(
        pMidHip.distanceTo(new THREE.Vector3(pose.torsoPos.x, pose.torsoPos.y, pose.torsoPos.z)),
        `${posture} Mid-HJC drift`,
      ).toBeLessThan(0.002);

      if (posture !== 'offbike') {
        // Both palm centers (0.5 * (Hand + Middle1)) land within < 22 mm of handlebar/hood/drop center
        const estPalmR = pHandR.clone().lerp(pM1, 0.52);
        const targetR = new THREE.Vector3(
          pose.arms[0].handPos.x,
          pose.arms[0].handPos.y,
          pose.arms[0].handPos.z,
        );
        expect(estPalmR.distanceTo(targetR), `${posture} right palm contact`).toBeLessThan(0.022);
        const eL = new THREE.Euler(
          pose.arms[1].handRot.x,
          pose.arms[1].handRot.y,
          pose.arms[1].handRot.z,
          'XYZ',
        );
        const fwdL = new THREE.Vector3(0, 0, 1).applyEuler(eL).normalize();
        const upL = new THREE.Vector3(0, 1, 0).applyEuler(eL);
        upL.addScaledVector(fwdL, -upL.dot(fwdL)).normalize();
        const estPalmL = pHandL.clone().addScaledVector(fwdL, 0.045).addScaledVector(upL, -0.018);
        const targetL = new THREE.Vector3(
          pose.arms[1].handPos.x,
          pose.arms[1].handPos.y,
          pose.arms[1].handPos.z,
        );
        expect(estPalmL.distanceTo(targetL), `${posture} left palm contact`).toBeLessThan(0.022);
      }

      if (posture === 'cruise') {
        // Palm forward (Middle1 - Hand) points forward (+Z) along hoods, NOT sideways (±X)
        vHandFwd.subVectors(pM1, pHandR).normalize();
        expect(vHandFwd.z, 'cruise right hand should point forward (+Z)').toBeGreaterThan(0.75);
        expect(Math.abs(vHandFwd.x), 'cruise right hand should not point sideways').toBeLessThan(0.35);
      }

      // Measure palm-normal curl projection on right & left Index2 relative to Index1
      const apR = pose.arms[0];
      eHand.set(apR.handRot.x, apR.handRot.y, apR.handRot.z, 'XYZ');
      vPalmDown.set(0, -1, 0).applyEuler(eHand).normalize();
      const segLen = Math.max(1e-5, pRI2.distanceTo(pRI1));
      const palmCurlProjR = pRI2.clone().sub(pRI1).dot(vPalmDown) / segLen;
      curlByPosture.set(posture, palmCurlProjR);

      if (posture === 'cruise' || posture === 'sprint') {
        const apL = pose.arms[1];
        const eHandL = new THREE.Euler(apL.handRot.x, apL.handRot.y, apL.handRot.z, 'XYZ');
        const vPalmL = new THREE.Vector3(0, -1, 0).applyEuler(eHandL).normalize();
        const palmCurlProjL =
          pLI2.clone().sub(pLI1).dot(vPalmL) / Math.max(1e-5, pLI2.distanceTo(pLI1));
        expect(palmCurlProjR, `${posture} right index curls palm-inward`).toBeGreaterThan(0.5);
        expect(palmCurlProjL, `${posture} left index curls palm-inward`).toBeGreaterThan(0.5);
      }
    }

    // Riding grip curl must be noticeably stronger than relaxed offbike hand
    expect(curlByPosture.get('cruise')!).toBeGreaterThan(curlByPosture.get('offbike')! + 0.4);
    expect(curlByPosture.get('sprint')!).toBeGreaterThan(curlByPosture.get('offbike')! + 0.4);
  });

  it('rescales -Z-facing Soldier-like Mixamo rigs live across Styles with distinct elbow/neck postures and non-destructive detachment', () => {
    const model = new THREE.Group();
    model.name = 'SoldierRoot';

    // Match Soldier.glb hierarchy: Character rotated -PI/2 X, scaled 0.01, facing -Z
    const character = new THREE.Group();
    character.name = 'Character';
    character.rotation.x = -Math.PI / 2;
    character.scale.setScalar(0.01);
    model.add(character);

    const bones: THREE.Bone[] = [];
    const addBone = (name: string, parent: THREE.Object3D, x: number, y: number, z: number) => {
      const b = new THREE.Bone();
      b.name = name;
      b.position.set(x, y, z);
      parent.add(b);
      bones.push(b);
      return b;
    };

    // Under Character rotation.x = -PI/2: local (x, y, z) -> world (x, z, -y) * 0.01
    // Facing -Z means rider Left is at -X, rider Right is at +X before auto-flip!
    const hips = addBone('mixamorigHips', character, 0, 0, 106);
    const spine = addBone('mixamorigSpine', hips, 0, 0, 10);
    const spine1 = addBone('mixamorigSpine1', spine, 0, 0, 11);
    const spine2 = addBone('mixamorigSpine2', spine1, 0, 0, 13);
    const neck = addBone('mixamorigNeck', spine2, 0, 0, 14);
    addBone('mixamorigHead', neck, 0, 0, 10);

    const shR = addBone('mixamorigRightShoulder', spine2, 6, 0, 11);
    const armR = addBone('mixamorigRightArm', shR, 14, 0, 0);
    const foreR = addBone('mixamorigRightForeArm', armR, 23, 0, 0);
    const handR = addBone('mixamorigRightHand', foreR, 24, 0, 0);
    const rMid1 = addBone('mixamorigRightHandMiddle1', handR, 14, 0, 0);
    const rIdx1 = addBone('mixamorigRightHandIndex1', handR, 13, 2, 0);
    const rIdx2 = addBone('mixamorigRightHandIndex2', rIdx1, 4, 0, 0);

    const shL = addBone('mixamorigLeftShoulder', spine2, -6, 0, 11);
    const armL = addBone('mixamorigLeftArm', shL, -14, 0, 0);
    const foreL = addBone('mixamorigLeftForeArm', armL, -23, 0, 0);
    const handL = addBone('mixamorigLeftHand', foreL, -24, 0, 0);
    const lMid1 = addBone('mixamorigLeftHandMiddle1', handL, -14, 0, 0);
    const lIdx1 = addBone('mixamorigLeftHandIndex1', handL, -13, 2, 0);
    const lIdx2 = addBone('mixamorigLeftHandIndex2', lIdx1, -4, 0, 0);

    const hipR = addBone('mixamorigRightUpLeg', hips, 10, 0, -5);
    const kneeR = addBone('mixamorigRightLeg', hipR, 0, 0, -43);
    addBone('mixamorigRightFoot', kneeR, 0, 0, -44);

    const hipL = addBone('mixamorigLeftUpLeg', hips, -10, 0, -5);
    const kneeL = addBone('mixamorigLeftLeg', hipL, 0, 0, -43);
    addBone('mixamorigLeftFoot', kneeL, 0, 0, -44);

    model.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    const geo = new THREE.BoxGeometry(10, 10, 10);
    const count = geo.attributes.position.count;
    const si = new Uint16Array(count * 4);
    const sw = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) sw[i * 4] = 1;
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
    mesh.bind(skeleton);
    character.add(mesh);

    const initialStyle = resolveRiderStyle('power-climber');
    const driver = createGlbHumanoidDriver(model, {
      thighLengthM: initialStyle.thighLengthM,
      shinLengthM: initialStyle.shinLengthM,
      autoScale: true,
    });
    expect(driver.report.flippedFacing).toBe(true);

    // Capture each hand bone's bind-pose local palm-down axis after auto-flip
    model.updateMatrixWorld(true);
    const qBindInvR = handR.getWorldQuaternion(new THREE.Quaternion()).invert();
    const qBindInvL = handL.getWorldQuaternion(new THREE.Quaternion()).invert();
    const localPalmR = new THREE.Vector3(0, -1, 0).applyQuaternion(qBindInvR).normalize();
    const localPalmL = new THREE.Vector3(0, -1, 0).applyQuaternion(qBindInvL).normalize();

    const styleIds = ['power-climber', 'aero-bullet'] as const;
    const scaleByStyle = new Map<string, number>();
    const cruiseMetrics = new Map<string, { elbowY: number; elbowAbsX: number; neckY: number }>();

    const pHR = new THREE.Vector3();
    const pHL = new THREE.Vector3();
    const pMidHip = new THREE.Vector3();
    const pHandR = new THREE.Vector3();
    const pHandL = new THREE.Vector3();
    const pRM1 = new THREE.Vector3();
    const pLM1 = new THREE.Vector3();
    const pRI1 = new THREE.Vector3();
    const pRI2 = new THREE.Vector3();
    const pElbR = new THREE.Vector3();
    const pNeck = new THREE.Vector3();
    const qLiveR = new THREE.Quaternion();
    const qLiveL = new THREE.Quaternion();

    for (const styleId of styleIds) {
      const style = resolveRiderStyle(styleId);
      driver.setStature(style.thighLengthM, style.shinLengthM);
      scaleByStyle.set(styleId, driver.report.scaleFactor);

      for (const posture of ['climb', 'cruise', 'sprint'] as const) {
        const pose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
          crankAngle: Math.PI / 2,
          cadenceRpm: posture === 'sprint' ? 110 : posture === 'climb' ? 74 : 82,
          powerW: posture === 'sprint' ? 780 : posture === 'climb' ? 265 : 180,
          ftpW: 220,
          gradePct: posture === 'climb' ? 7.5 : 0,
          leanRad: 0,
          elapsedTime: 0.5,
          posture,
          bbPosition: BB,
          style,
        });
        driver.update(pose);
        model.updateMatrixWorld(true);

        hipR.getWorldPosition(pHR);
        hipL.getWorldPosition(pHL);
        pMidHip.lerpVectors(pHR, pHL, 0.5);
        handR.getWorldPosition(pHandR);
        handL.getWorldPosition(pHandL);
        rMid1.getWorldPosition(pRM1);
        lMid1.getWorldPosition(pLM1);
        rIdx1.getWorldPosition(pRI1);
        rIdx2.getWorldPosition(pRI2);
        foreR.getWorldPosition(pElbR);
        neck.getWorldPosition(pNeck);

        expect(
          pMidHip.distanceTo(new THREE.Vector3(pose.torsoPos.x, pose.torsoPos.y, pose.torsoPos.z)),
          `${styleId} ${posture} Mid-HJC drift`,
        ).toBeLessThan(0.002);

        // Palm center (0.52 * (Hand -> Middle1)) lands directly on handlebar/hood/drop center
        const estPalmR = pHandR.clone().lerp(pRM1, 0.52);
        const estPalmL = pHandL.clone().lerp(pLM1, 0.52);
        expect(
          estPalmR.distanceTo(
            new THREE.Vector3(pose.arms[0].handPos.x, pose.arms[0].handPos.y, pose.arms[0].handPos.z),
          ),
          `${styleId} ${posture} right palm contact`,
        ).toBeLessThan(0.022);
        expect(
          estPalmL.distanceTo(
            new THREE.Vector3(pose.arms[1].handPos.x, pose.arms[1].handPos.y, pose.arms[1].handPos.z),
          ),
          `${styleId} ${posture} left palm contact`,
        ).toBeLessThan(0.022);

        // Verify grip-specific hand orientations & finger curl directions on Power Climber
        if (styleId === 'power-climber') {
          handR.getWorldQuaternion(qLiveR);
          handL.getWorldQuaternion(qLiveL);
          const palmNormalR = localPalmR.clone().applyQuaternion(qLiveR).normalize();
          const palmNormalL = localPalmL.clone().applyQuaternion(qLiveL).normalize();

          if (posture === 'climb') {
            expect(pose.handGrip).toBe('tops');
            expect(palmNormalR.y, 'climb tops right palm faces DOWN').toBeLessThan(-0.85);
            expect(palmNormalL.y, 'climb tops left palm faces DOWN').toBeLessThan(-0.85);
            expect(pRI2.y - pRI1.y, 'climb tops right index curls DOWN').toBeLessThan(-0.005);
          } else if (posture === 'cruise') {
            expect(pose.handGrip).toBe('hoods');
            expect(palmNormalR.x, 'cruise hoods right palm faces INWARD (+X)').toBeGreaterThan(0.75);
            expect(palmNormalL.x, 'cruise hoods left palm faces INWARD (-X)').toBeLessThan(-0.75);
            expect(pRI2.x - pRI1.x, 'cruise hoods right index curls INWARD').toBeGreaterThan(0.005);
          } else if (posture === 'sprint') {
            expect(pose.handGrip).toBe('drops');
            expect(palmNormalR.x, 'sprint drops right palm strictly INWARD (+X)').toBeGreaterThan(0.9);
            expect(palmNormalL.x, 'sprint drops left palm strictly INWARD (-X)').toBeLessThan(-0.9);
            expect(pRI2.x - pRI1.x, 'sprint drops right index curls tightly INWARD').toBeGreaterThan(0.005);
          }
        }

        if (posture === 'cruise') {
          cruiseMetrics.set(styleId, {
            elbowY: pElbR.y,
            elbowAbsX: Math.abs(pElbR.x),
            neckY: pNeck.y,
          });
        }
      }
    }
    void lIdx1;
    void lIdx2;

    // Aero Bullet sits visibly lower in neck (> 2 cm on short 47 cm Soldier arms on 180 cm bike) and right elbow (> 5 cm) than Power Climber
    expect(cruiseMetrics.get('power-climber')!.neckY - cruiseMetrics.get('aero-bullet')!.neckY).toBeGreaterThan(0.02);
    expect(cruiseMetrics.get('power-climber')!.elbowY - cruiseMetrics.get('aero-bullet')!.elbowY).toBeGreaterThan(0.05);

    // Non-destructive detachment preserves the character across two CyclistRig3D instances
    const wrapped = {
      root: model,
      report: driver.report,
      headBone: driver.headBone,
      update: driver.update,
      setStature: driver.setStature,
      dispose: () => {
        geo.dispose();
        (mesh.material as THREE.Material).dispose();
      },
    };
    const rigA = createCyclistRig3D({ role: 'player', style: resolveRiderStyle('power-climber') });
    rigA.setGlbCharacter?.(wrapped, true, false);
    expect(rigA.body!.visible).toBe(false);
    rigA.setGlbCharacter?.(null, true, false);
    expect(rigA.body!.visible).toBe(true);
    rigA.dispose();

    const rigB = createCyclistRig3D({ role: 'player', style: resolveRiderStyle('aero-bullet') });
    rigB.setGlbCharacter?.(wrapped, true, false);
    rigB.update(1.0, {
      crankAngle: Math.PI / 2,
      wheelAngle: 0,
      cadenceRpm: 85,
      powerW: 200,
      ftpW: 220,
      gradePct: 0,
      leanRad: 0,
      drafting: false,
      elapsedTime: 0.2,
      posture: 'cruise',
    });
    expect(rigB.getGlbReport?.()?.flippedFacing).toBe(true);
    rigB.dispose();
  });

  it('applies a convex cycling C-curve to upright external .GLB spines (lower back more vertical than upper back)', () => {
    const syn = buildSyntheticBoneHierarchy([
      { name: 'DEF-pelvis', pos: [0, 0.9, 0] },
      { name: 'DEF-spine_01', parent: 'DEF-pelvis', pos: [0, 0.09, 0] },
      { name: 'DEF-spine_02', parent: 'DEF-spine_01', pos: [0, 0.145, 0] },
      { name: 'DEF-neck', parent: 'DEF-spine_02', pos: [0, 0.25, 0] },
      { name: 'DEF-head', parent: 'DEF-neck', pos: [0, 0.085, 0] },
      { name: 'DEF-clavicle_R', parent: 'DEF-spine_02', pos: [-0.025, 0.22, 0.02] },
      { name: 'DEF-upper_arm_R', parent: 'DEF-clavicle_R', pos: [-0.14, 0.02, 0] },
      { name: 'DEF-forearm_R', parent: 'DEF-upper_arm_R', pos: [-0.26, 0, 0] },
      { name: 'DEF-hand_R', parent: 'DEF-forearm_R', pos: [-0.22, 0, 0] },
      { name: 'DEF-clavicle_L', parent: 'DEF-spine_02', pos: [0.025, 0.22, 0.02] },
      { name: 'DEF-upper_arm_L', parent: 'DEF-clavicle_L', pos: [0.14, 0.02, 0] },
      { name: 'DEF-forearm_L', parent: 'DEF-upper_arm_L', pos: [0.26, 0, 0] },
      { name: 'DEF-hand_L', parent: 'DEF-forearm_L', pos: [0.22, 0, 0] },
      { name: 'DEF-thigh_R', parent: 'DEF-pelvis', pos: [-0.088, 0, 0] },
      { name: 'DEF-shin_R', parent: 'DEF-thigh_R', pos: [0, -0.405, 0] },
      { name: 'DEF-foot_R', parent: 'DEF-shin_R', pos: [0, -0.385, 0] },
      { name: 'DEF-thigh_L', parent: 'DEF-pelvis', pos: [0.088, 0, 0] },
      { name: 'DEF-shin_L', parent: 'DEF-thigh_L', pos: [0, -0.405, 0] },
      { name: 'DEF-foot_L', parent: 'DEF-shin_L', pos: [0, -0.385, 0] },
    ]);
    const driver = createGlbHumanoidDriver(syn.root);
    const pPel = new THREE.Vector3();
    const pSp1 = new THREE.Vector3();
    const pSp2 = new THREE.Vector3();
    const pNck = new THREE.Vector3();
    const segElevDeg = (a: THREE.Vector3, b: THREE.Vector3) =>
      (Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)) * 180) / Math.PI;

    for (const posture of ['cruise', 'sprint', 'tuck'] as const) {
      const blend = createRiderPoseBlendState();
      const pose = solveRiderPose(blend, 1.0, {
        crankAngle: posture === 'tuck' ? Math.PI / 2 : 0.4,
        cadenceRpm: posture === 'tuck' ? 0 : 90,
        powerW: posture === 'sprint' ? 780 : 200,
        ftpW: 220,
        gradePct: posture === 'tuck' ? -8 : 0,
        leanRad: 0,
        elapsedTime: 0,
        posture,
        bbPosition: BB,
      });
      driver.update(pose);
      syn.root.updateMatrixWorld(true);
      syn.byName.get('DEF-pelvis')!.getWorldPosition(pPel);
      syn.byName.get('DEF-spine_01')!.getWorldPosition(pSp1);
      syn.byName.get('DEF-spine_02')!.getWorldPosition(pSp2);
      syn.byName.get('DEF-neck')!.getWorldPosition(pNck);
      const lowerDeg = segElevDeg(pPel, pSp1);
      const upperDeg = segElevDeg(pSp2, pNck);
      expect(lowerDeg - upperDeg, `${posture} lower back should be more vertical than upper back`).toBeGreaterThanOrEqual(15);
    }

    const offPose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
      crankAngle: 0,
      cadenceRpm: 0,
      powerW: 0,
      ftpW: 220,
      gradePct: 0,
      leanRad: 0,
      elapsedTime: 0,
      posture: 'offbike',
      bbPosition: BB,
    });
    driver.update(offPose);
    syn.root.updateMatrixWorld(true);
    syn.byName.get('DEF-pelvis')!.getWorldPosition(pPel);
    syn.byName.get('DEF-spine_01')!.getWorldPosition(pSp1);
    syn.byName.get('DEF-spine_02')!.getWorldPosition(pSp2);
    syn.byName.get('DEF-neck')!.getWorldPosition(pNck);
    expect(Math.abs(segElevDeg(pPel, pSp1) - segElevDeg(pSp2, pNck))).toBeLessThan(5);
  });

  it('recolors VeloVista GLB clothing zones live while preserving face, skin, hair, and hardware', () => {
    const group = new THREE.Group();
    const clothingSpecs: Array<{ name: string; initialHex: number; slot: string }> = [
      { name: 'Mat_Jersey_Alpecin_Denim', initialHex: 0x1b3152, slot: 'jersey_main' },
      { name: 'Mat_Jersey_Crimson', initialHex: 0xd62839, slot: 'jersey_stripe' },
      { name: 'Mat_Jersey_White', initialHex: 0xf4f6fa, slot: 'jersey_white' },
      { name: 'Mat_BibShorts', initialHex: 0x11151e, slot: 'bibs' },
      { name: 'Mat_Socks', initialHex: 0xf4f6fa, slot: 'socks' },
      { name: 'Mat_Shoe_Upper', initialHex: 0xf6f8fc, slot: 'shoe_upper' },
      { name: 'Mat_Helmet_Shell', initialHex: 0xf7f9fc, slot: 'helmet_shell' },
      { name: 'Mat_Eyewear_Lens_PrizmRuby', initialHex: 0xe05224, slot: 'eyewear_lens' },
    ];
    const preservedSpecs: Array<{ name: string; initialHex: number; withMap?: boolean }> = [
      { name: 'Mat_Skin', initialHex: 0xce936d },
      { name: 'Mat_Face', initialHex: 0xffffff, withMap: true },
      { name: 'Mat_Lips', initialHex: 0xad6b58 },
      { name: 'Mat_Hair', initialHex: 0x5f4830 },
      { name: 'Mat_Shoe_Sole', initialHex: 0x121620 },
      { name: 'Mat_Shoe_BOA_Silver', initialHex: 0xc8d0dc },
      { name: 'Mat_Helmet_Dark', initialHex: 0x141820 },
      { name: 'Mat_Helmet_Accent', initialHex: 0x242b36 },
      { name: 'Mat_Eyewear_Frame', initialHex: 0xf5f7fb },
    ];

    const matsByName = new Map<string, THREE.MeshStandardMaterial>();
    const geo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const dummyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);

    for (const spec of clothingSpecs) {
      expect(classifyGlbApparelMaterial(spec.name)).toBe(spec.slot);
      const mat = new THREE.MeshStandardMaterial({ name: spec.name, color: spec.initialHex });
      matsByName.set(spec.name, mat);
      group.add(new THREE.Mesh(geo, mat));
    }
    for (const spec of preservedSpecs) {
      expect(classifyGlbApparelMaterial(spec.name)).toBeNull();
      const mat = new THREE.MeshStandardMaterial({
        name: spec.name,
        color: spec.initialHex,
        ...(spec.withMap ? { map: dummyTex } : {}),
      });
      matsByName.set(spec.name, mat);
      group.add(new THREE.Mesh(geo, mat));
    }

    const ctrl = createGlbApparelController(group);
    expect(ctrl.slotCount).toBe(8);

    const kitsToTest = [
      'pro-raglan-navy',
      'midnight-stealth',
      'kyoto-blossom',
    ];
    for (const kitId of kitsToTest) {
      const kit = APPAREL_CATALOG.find((a) => a.id === kitId)!;
      expect(kit, `Missing kit ${kitId}`).toBeDefined();
      expect(ctrl.apply(kit)).toBe(8);

      expect(matsByName.get('Mat_Jersey_Alpecin_Denim')!.map).toBeNull();
      expect(matsByName.get('Mat_Jersey_Crimson')!.map).toBeNull();
      expect(matsByName.get('Mat_Jersey_White')!.map).toBeNull();
      expect(matsByName.get('Mat_Jersey_Alpecin_Denim')!.color.getHex()).toBe(kit.jerseyHex);
      expect(matsByName.get('Mat_Jersey_Crimson')!.color.getHex()).toBe(kit.stripeHex);
      expect(matsByName.get('Mat_Jersey_White')!.color.getHex()).toBe(
        kit.gussetHex ?? 0xf8fafc,
      );
      expect(matsByName.get('Mat_BibShorts')!.color.getHex()).toBe(kit.bibHex);
      expect(matsByName.get('Mat_Socks')!.color.getHex()).toBe(kit.sockHex);
      expect(matsByName.get('Mat_Shoe_Upper')!.color.getHex()).toBe(kit.shoeHex);
      expect(matsByName.get('Mat_Helmet_Shell')!.color.getHex()).toBe(kit.helmetHex);
      expect(matsByName.get('Mat_Eyewear_Lens_PrizmRuby')!.color.getHex()).toBe(kit.visorHex);

      for (const spec of preservedSpecs) {
        expect(matsByName.get(spec.name)!.color.getHex()).toBe(spec.initialHex);
      }
    }

    // Reverting to null restores every clothing zone to its original baked color
    expect(ctrl.apply(null)).toBe(8);
    for (const spec of clothingSpecs) {
      expect(matsByName.get(spec.name)!.color.getHex()).toBe(spec.initialHex);
    }

    // Attaching a GLB character to a CyclistRig3D automatically applies the rig's apparel preset
    const stealthKit = APPAREL_CATALOG.find((a) => a.id === 'midnight-stealth')!;
    let receivedKitId: string | null = null;
    const mockGlb = {
      root: group,
      report: {
        convention: 'blender' as const,
        matchedSlots: [],
        missingSlots: [],
        totalBones: 49,
        skinnedMeshCount: 1,
        morphTargetNames: [],
        fingerBoneCount: 0,
        scaleFactor: 1,
        flippedFacing: false,
        hasSpine: true,
        isRideableHumanoid: true,
      },
      headBone: null,
      apparelSlotCount: ctrl.slotCount,
      applyApparel: (kit: typeof stealthKit | null) => {
        receivedKitId = kit?.id ?? null;
        return ctrl.apply(kit);
      },
      update: () => {},
      setStature: () => {},
      dispose: () => {},
    };
    const rig = createCyclistRig3D({ role: 'player', apparel: stealthKit });
    rig.setGlbCharacter?.(mockGlb, true, false);
    expect(receivedKitId).toBe('midnight-stealth');
    expect(matsByName.get('Mat_Jersey_Alpecin_Denim')!.color.getHex()).toBe(stealthKit.jerseyHex);
    rig.dispose();

    geo.dispose();
    dummyTex.dispose();
    matsByName.forEach((m) => m.dispose());
  });

  it('keeps clavicle local rotations free of axial counter-twist across all 6 postures', () => {
    const syn = buildSyntheticBoneHierarchy([
      { name: 'DEF-pelvis', pos: [0, 0.90, 0] },
      { name: 'DEF-spine_01', parent: 'DEF-pelvis', pos: [0, 0.09, 0] },
      { name: 'DEF-spine_02', parent: 'DEF-spine_01', pos: [0, 0.145, 0] },
      { name: 'DEF-neck', parent: 'DEF-spine_02', pos: [0, 0.25, -0.012] },
      { name: 'DEF-head', parent: 'DEF-neck', pos: [0, 0.083, 0.006] },
      { name: 'DEF-clavicle_R', parent: 'DEF-spine_02', pos: [-0.025, 0.22, 0.022] },
      { name: 'DEF-upper_arm_R', parent: 'DEF-clavicle_R', pos: [-0.143, 0.02, -0.027] },
      { name: 'DEF-forearm_R', parent: 'DEF-upper_arm_R', pos: [-0.254, 0, 0] },
      { name: 'DEF-hand_R', parent: 'DEF-forearm_R', pos: [-0.22, 0, 0] },
      { name: 'DEF-clavicle_L', parent: 'DEF-spine_02', pos: [0.025, 0.22, 0.022] },
      { name: 'DEF-upper_arm_L', parent: 'DEF-clavicle_L', pos: [0.143, 0.02, -0.027] },
      { name: 'DEF-forearm_L', parent: 'DEF-upper_arm_L', pos: [0.254, 0, 0] },
      { name: 'DEF-hand_L', parent: 'DEF-forearm_L', pos: [0.22, 0, 0] },
      { name: 'DEF-thigh_R', parent: 'DEF-pelvis', pos: [-0.09, 0, 0] },
      { name: 'DEF-shin_R', parent: 'DEF-thigh_R', pos: [0, -0.41, 0] },
      { name: 'DEF-foot_R', parent: 'DEF-shin_R', pos: [0, -0.40, 0] },
      { name: 'DEF-thigh_L', parent: 'DEF-pelvis', pos: [0.09, 0, 0] },
      { name: 'DEF-shin_L', parent: 'DEF-thigh_L', pos: [0, -0.41, 0] },
      { name: 'DEF-foot_L', parent: 'DEF-shin_L', pos: [0, -0.40, 0] },
    ]);
    const bindClavR = syn.byName.get('DEF-clavicle_R')!.quaternion.clone();
    const bindClavL = syn.byName.get('DEF-clavicle_L')!.quaternion.clone();

    const driver = createGlbHumanoidDriver(syn.root, { autoScale: true });
    for (const posture of ALL_POSTURES) {
      const pose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
        crankAngle: posture === 'tuck' ? Math.PI / 2 : 0.4,
        cadenceRpm: posture === 'offbike' ? 0 : 88,
        powerW: posture === 'sprint' ? 900 : 200,
        ftpW: 220,
        gradePct: posture.includes('climb') ? 8 : 0,
        leanRad: 0,
        elapsedTime: 0,
        posture,
        bbPosition: BB,
      });
      driver.update(pose);
      const degR = (syn.byName.get('DEF-clavicle_R')!.quaternion.angleTo(bindClavR) * 180) / Math.PI;
      const degL = (syn.byName.get('DEF-clavicle_L')!.quaternion.angleTo(bindClavL) * 180) / Math.PI;
      expect(degR, `${posture} DEF-clavicle_R delta`).toBeLessThan(35);
      expect(degL, `${posture} DEF-clavicle_L delta`).toBeLessThan(35);
    }
  });

  it('generates/repairs metric box UVs while preserving valid UV layouts', () => {
    // 1. UV-less geometry gets generated box UVs
    const noUvGeo = new THREE.BoxGeometry(0.1, 0.2, 0.3);
    noUvGeo.deleteAttribute('uv');
    expect(noUvGeo.attributes.uv).toBeUndefined();
    expect(ensureMetricBoxUvs(noUvGeo, 0.05)).toBe(true);
    expect(noUvGeo.attributes.uv).toBeDefined();
    expect(noUvGeo.attributes.uv.count).toBe(noUvGeo.attributes.position.count);

    // 2. Collapsed v=0 UV geometry gets repaired
    const collapsedGeo = new THREE.BoxGeometry(0.1, 0.2, 0.3);
    const colUv = collapsedGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < colUv.count; i++) colUv.setXY(i, 0.5, 0);
    expect(ensureMetricBoxUvs(collapsedGeo, 0.05)).toBe(true);
    const repairedUv = collapsedGeo.attributes.uv as THREE.BufferAttribute;
    let minV = Infinity;
    let maxV = -Infinity;
    for (let i = 0; i < repairedUv.count; i++) {
      const v = repairedUv.getY(i);
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    expect(maxV - minV).toBeGreaterThan(0.5);

    // 3. Valid UV geometry is left untouched
    const validGeo = new THREE.BoxGeometry(0.1, 0.2, 0.3);
    const origFirstU = validGeo.attributes.uv.getX(0);
    expect(ensureMetricBoxUvs(validGeo, 0.05)).toBe(false);
    expect(validGeo.attributes.uv.getX(0)).toBe(origFirstU);

    noUvGeo.dispose();
    collapsedGeo.dispose();
    validGeo.dispose();
  });

  it('enhances GLB material PBR properties while preserving Mat_Face maps and 8-zone apparel recoloring', () => {
    const group = new THREE.Group();
    const dummyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const makeMesh = (name: string, matOpts: THREE.MeshStandardMaterialParameters) => {
      const geo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
      geo.deleteAttribute('uv');
      const mat = new THREE.MeshStandardMaterial({ name, ...matOpts });
      const mesh = new THREE.Mesh(geo, mat);
      group.add(mesh);
      return { mesh, mat, geo };
    };

    const jerseyMain = makeMesh('Mat_Jersey_Alpecin_Denim', { color: 0x1b3152 });
    const jerseyStripe = makeMesh('Mat_Jersey_Crimson', { color: 0xd62839 });
    const jerseyWhite = makeMesh('Mat_Jersey_White', { color: 0xf4f6fa });
    const bibs = makeMesh('Mat_BibShorts', { color: 0x11151e });
    const socks = makeMesh('Mat_Socks', { color: 0xf4f6fa });
    const shoeUpper = makeMesh('Mat_Shoe_Upper', { color: 0xf6f8fc });
    const helmetShell = makeMesh('Mat_Helmet_Shell', { color: 0xf7f9fc });
    const eyewearLens = makeMesh('Mat_Eyewear_Lens_PrizmRuby', { color: 0xe05224 });
    const skin = makeMesh('Mat_Skin', { color: 0xce936d });
    const sole = makeMesh('Mat_Shoe_Sole', { color: 0x121620 });
    const boa = makeMesh('Mat_Shoe_BOA_Silver', { color: 0xc8d0dc });
    const face = makeMesh('Mat_Face', { color: 0xffffff, map: dummyTex });

    const count = enhanceGlbMaterials(group);
    expect(count).toBe(12);

    // Cloth/skin/carbon meshes received repaired UVs while mat.map remains unset for recoloring
    expect(jerseyMain.geo.attributes.uv).toBeDefined();
    expect(jerseyMain.mat.map).toBeNull();
    expect(jerseyMain.mat.roughness).toBeCloseTo(0.92, 2);
    expect(jerseyMain.mat.envMapIntensity).toBeCloseTo(0.15, 2);
    expect(bibs.mat.roughness).toBeCloseTo(0.92, 2);
    expect(skin.mat.roughness).toBeCloseTo(0.72, 2);
    expect(sole.mat.roughness).toBeCloseTo(0.42, 2);
    expect(sole.mat.envMapIntensity).toBeCloseTo(1.45, 2);
    expect(helmetShell.mat.roughness).toBeCloseTo(0.18, 2);
    expect(helmetShell.mat.envMapIntensity).toBeCloseTo(1.65, 2);
    expect(shoeUpper.mat.roughness).toBeCloseTo(0.34, 2);
    expect(eyewearLens.mat.roughness).toBeCloseTo(0.05, 2);
    expect(eyewearLens.mat.metalness).toBeCloseTo(0.85, 2);
    expect(eyewearLens.mat.envMapIntensity).toBeCloseTo(2.2, 2);
    expect(boa.mat.metalness).toBeCloseTo(0.9, 2);
    expect(boa.mat.envMapIntensity).toBeCloseTo(1.8, 2);

    // Pre-authored Mat_Face texture preserved untouched
    expect(face.mat.map).toBe(dummyTex);
    expect(face.mat.envMapIntensity).toBeCloseTo(0.25, 2);

    // Live 8-zone Apparel recoloring continues to detect and recolor all 8 slots
    const ctrl = createGlbApparelController(group);
    expect(ctrl.slotCount).toBe(8);
    expect(ctrl.apply(APPAREL_CATALOG[0])).toBe(8);
    expect(jerseyMain.mat.color.getHex()).toBe(APPAREL_CATALOG[0].jerseyHex);
    expect(face.mat.color.getHex()).toBe(0xffffff);

    for (const item of [
      jerseyMain,
      jerseyStripe,
      jerseyWhite,
      bibs,
      socks,
      shoeUpper,
      helmetShell,
      eyewearLens,
      skin,
      sole,
      boa,
      face,
    ]) {
      item.geo.dispose();
      item.mat.dispose();
    }
    dummyTex.dispose();
  });

  it('recognizes Sketchfab Character Creator (CC_Base_*_0xx) rigs, promotes shared Hip root, and detects fingers', () => {
    const cc = buildSyntheticBoneHierarchy([
      { name: 'RL_BoneRoot_03', pos: [0, 0, 0] },
      { name: 'CC_Base_Hip_04', parent: 'RL_BoneRoot_03', pos: [0, 0.96, 0] },
      // CC3+ splits Hip -> {Pelvis (legs), Waist (spine)}
      { name: 'CC_Base_Pelvis_05', parent: 'CC_Base_Hip_04', pos: [0, 0, 0] },
      { name: 'CC_Base_L_Thigh_06', parent: 'CC_Base_Pelvis_05', pos: [0.09, -0.02, 0] },
      { name: 'CC_Base_L_Calf_07', parent: 'CC_Base_L_Thigh_06', pos: [0, -0.44, 0] },
      { name: 'CC_Base_L_Foot_08', parent: 'CC_Base_L_Calf_07', pos: [0, -0.42, 0] },
      { name: 'CC_Base_R_Thigh_020', parent: 'CC_Base_Pelvis_05', pos: [-0.09, -0.02, 0] },
      { name: 'CC_Base_R_Calf_021', parent: 'CC_Base_R_Thigh_020', pos: [0, -0.44, 0] },
      { name: 'CC_Base_R_Foot_023', parent: 'CC_Base_R_Calf_021', pos: [0, -0.42, 0] },
      { name: 'CC_Base_Waist_035', parent: 'CC_Base_Hip_04', pos: [0, 0.08, 0] },
      { name: 'CC_Base_Spine01_036', parent: 'CC_Base_Waist_035', pos: [0, 0.12, 0] },
      { name: 'CC_Base_Spine02_037', parent: 'CC_Base_Spine01_036', pos: [0, 0.18, 0] },
      { name: 'CC_Base_NeckTwist01_038', parent: 'CC_Base_Spine02_037', pos: [0, 0.14, 0] },
      { name: 'CC_Base_Head_040', parent: 'CC_Base_NeckTwist01_038', pos: [0, 0.1, 0] },
      { name: 'CC_Base_L_Clavicle_051', parent: 'CC_Base_Spine02_037', pos: [0.04, 0.12, 0] },
      { name: 'CC_Base_L_Upperarm_052', parent: 'CC_Base_L_Clavicle_051', pos: [0.14, 0, 0] },
      { name: 'CC_Base_L_Forearm_053', parent: 'CC_Base_L_Upperarm_052', pos: [0.26, 0, 0] },
      { name: 'CC_Base_L_Hand_057', parent: 'CC_Base_L_Forearm_053', pos: [0.24, 0, 0] },
      { name: 'CC_Base_L_Index1_067', parent: 'CC_Base_L_Hand_057', pos: [0.08, 0, 0.02] },
      { name: 'CC_Base_L_Mid2_065', parent: 'CC_Base_L_Hand_057', pos: [0.12, 0, 0] },
      { name: 'CC_Base_L_Pinky3_060', parent: 'CC_Base_L_Hand_057', pos: [0.14, 0, -0.02] },
      { name: 'CC_Base_R_Clavicle_079', parent: 'CC_Base_Spine02_037', pos: [-0.04, 0.12, 0] },
      { name: 'CC_Base_R_Upperarm_080', parent: 'CC_Base_R_Clavicle_079', pos: [-0.14, 0, 0] },
      { name: 'CC_Base_R_Forearm_081', parent: 'CC_Base_R_Upperarm_080', pos: [-0.26, 0, 0] },
      { name: 'CC_Base_R_Hand_085', parent: 'CC_Base_R_Forearm_081', pos: [-0.24, 0, 0] },
      { name: 'CC_Base_R_Thumb1_092', parent: 'CC_Base_R_Hand_085', pos: [-0.04, 0, 0.03] },
      { name: 'CC_Base_R_Mid1_089', parent: 'CC_Base_R_Hand_085', pos: [-0.08, 0, 0] },
      { name: 'CC_Base_R_Pinky3_0100', parent: 'CC_Base_R_Hand_085', pos: [-0.14, 0, -0.02] },
    ]);

    const mapped = mapHumanoidBones(cc.root);
    // Shared CC_Base_Hip_04 must be chosen so both legs and spine move together
    expect(mapped.bones.pelvis?.name).toBe('CC_Base_Hip_04');
    expect(mapped.bones.lumbar?.name).toBe('CC_Base_Spine01_036');
    expect(mapped.bones.thoracic?.name).toBe('CC_Base_Spine02_037');
    expect(mapped.bones.neck?.name).toBe('CC_Base_NeckTwist01_038');
    expect(mapped.bones.head?.name).toBe('CC_Base_Head_040');
    expect(mapped.bones.upperArmR?.name).toBe('CC_Base_R_Upperarm_080');
    expect(mapped.bones.hipL?.name).toBe('CC_Base_L_Thigh_06');
    expect(mapped.bones.ankleR?.name).toBe('CC_Base_R_Foot_023');

    const driver = createGlbHumanoidDriver(cc.root, { autoScale: true });
    expect(driver.report.isRideableHumanoid).toBe(true);
    expect(driver.report.matchedSlots.length).toBeGreaterThanOrEqual(21);
    expect(driver.report.fingerBoneCount).toBe(6);

    const style = resolveRiderStyle('power-climber');
    const pose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
      crankAngle: Math.PI / 2,
      cadenceRpm: 90,
      powerW: 200,
      ftpW: 220,
      gradePct: 0,
      leanRad: 0,
      elapsedTime: 0.5,
      posture: 'cruise',
      bbPosition: BB,
      style,
    });
    driver.update(pose);
    cc.root.updateMatrixWorld(true);
    const pNeck = new THREE.Vector3();
    const pHip = new THREE.Vector3();
    cc.byName.get('CC_Base_NeckTwist01_038')!.getWorldPosition(pNeck);
    cc.byName.get('CC_Base_Hip_04')!.getWorldPosition(pHip);
    expect(pNeck.z - pHip.z).toBeGreaterThan(0.2);
  });

  const inspectCompressedCyclistGlb = async (relPath: string) => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { MeshoptDecoder } = await import(
      'three/examples/jsm/libs/meshopt_decoder.module.js'
    );
    await MeshoptDecoder.ready;

    const glbPath = path.resolve(process.cwd(), relPath);
    const buf = fs.readFileSync(glbPath);
    expect(buf.byteLength).toBeLessThan(3.5 * 1024 * 1024);
    expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');

    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
      extensionsUsed?: string[];
      materials: Array<{ name?: string }>;
      nodes: Array<{
        name?: string;
        mesh?: number;
        skin?: number;
        translation?: [number, number, number];
        rotation?: [number, number, number, number];
        scale?: [number, number, number];
        children?: number[];
      }>;
      meshes: Array<{
        name?: string;
        extras?: { targetNames?: string[] };
        primitives: Array<{ attributes: { POSITION: number }; targets?: unknown[] }>;
      }>;
      skins: Array<{ joints: number[]; inverseBindMatrices?: number }>;
      accessors: Array<{
        min?: number[];
        max?: number[];
        bufferView: number;
        byteOffset?: number;
        count: number;
        componentType?: number;
        normalized?: boolean;
      }>;
      bufferViews: Array<{
        byteOffset?: number;
        byteLength: number;
        extensions?: {
          EXT_meshopt_compression?: {
            byteOffset?: number;
            byteLength: number;
            byteStride: number;
            count: number;
            mode: 'ATTRIBUTES' | 'TRIANGLES' | 'INDICES';
            filter?: 'NONE' | 'OCTAHEDRAL' | 'QUATERNION' | 'EXPONENTIAL';
          };
        };
      }>;
    };

    const binStart = 20 + jsonLen + 8;
    const decodeBufferView = (bvIdx: number): Uint8Array => {
      const bv = gltf.bufferViews[bvIdx];
      const ext = bv.extensions?.EXT_meshopt_compression;
      if (ext) {
        const src = new Uint8Array(
          buf.buffer,
          buf.byteOffset + binStart + (ext.byteOffset ?? 0),
          ext.byteLength,
        );
        const dst = new Uint8Array(ext.count * ext.byteStride);
        MeshoptDecoder.decodeGltfBuffer(
          dst,
          ext.count,
          ext.byteStride,
          src,
          ext.mode,
          ext.filter,
        );
        return dst;
      }
      return new Uint8Array(
        buf.buffer,
        buf.byteOffset + binStart + (bv.byteOffset ?? 0),
        bv.byteLength,
      );
    };

    const parentOf = new Map<number, number>();
    gltf.nodes.forEach((n, i) => n.children?.forEach((c) => parentOf.set(c, i)));
    const getNodeWorld = (nodeIdx: number): THREE.Matrix4 => {
      const chain: number[] = [];
      let cur: number | undefined = nodeIdx;
      while (cur !== undefined) {
        chain.unshift(cur);
        cur = parentOf.get(cur);
      }
      const m = new THREE.Matrix4();
      for (const id of chain) {
        const n = gltf.nodes[id];
        const t = new THREE.Vector3(...(n.translation ?? [0, 0, 0]));
        const q = new THREE.Quaternion(...(n.rotation ?? [0, 0, 0, 1]));
        const s = new THREE.Vector3(...(n.scale ?? [1, 1, 1]));
        m.multiply(new THREE.Matrix4().compose(t, q, s));
      }
      return m;
    };

    const bodyMeshIdx = gltf.meshes.findIndex((m) => m.name?.includes('Body'));
    expect(bodyMeshIdx).toBeGreaterThanOrEqual(0);
    const bodyMesh = gltf.meshes[bodyMeshIdx];
    const bodyNode = gltf.nodes.find((n) => n.mesh === bodyMeshIdx)!;
    expect(bodyNode).toBeTruthy();

    const skin = gltf.skins[bodyNode.skin ?? 0];
    const jointNames = skin.joints.map((j) => gltf.nodes[j]?.name ?? '');

    const ibmAcc = gltf.accessors[skin.inverseBindMatrices!];
    const ibmBytes = decodeBufferView(ibmAcc.bufferView);
    const ibmView = new DataView(ibmBytes.buffer, ibmBytes.byteOffset, ibmBytes.byteLength);
    const ibmOffset = ibmAcc.byteOffset ?? 0;
    const pelvisIdx = jointNames.indexOf('DEF-pelvis');
    expect(pelvisIdx).toBeGreaterThanOrEqual(0);
    const arr = new Array<number>(16);
    for (let k = 0; k < 16; k++) {
      arr[k] = ibmView.getFloat32(ibmOffset + (pelvisIdx * 16 + k) * 4, true);
    }
    const meshToWorld = getNodeWorld(skin.joints[pelvisIdx]).multiply(
      new THREE.Matrix4().fromArray(arr),
    );
    const posAcc = gltf.accessors[bodyMesh.primitives[0].attributes.POSITION];
    const scaleY = posAcc.componentType === 5122 && posAcc.normalized ? 1 / 32767 : 1;
    const pMin = new THREE.Vector3(0, (posAcc.min?.[1] ?? 0) * scaleY, 0).applyMatrix4(meshToWorld);
    const pMax = new THREE.Vector3(0, (posAcc.max?.[1] ?? 0) * scaleY, 0).applyMatrix4(meshToWorld);
    const heightY = Math.abs(pMax.y - pMin.y);

    const hipL = new THREE.Vector3().setFromMatrixPosition(
      getNodeWorld(skin.joints[jointNames.indexOf('DEF-thigh_L')]),
    );
    const kneeL = new THREE.Vector3().setFromMatrixPosition(
      getNodeWorld(skin.joints[jointNames.indexOf('DEF-shin_L')]),
    );
    const ankleL = new THREE.Vector3().setFromMatrixPosition(
      getNodeWorld(skin.joints[jointNames.indexOf('DEF-foot_L')]),
    );
    const shoulderL = new THREE.Vector3().setFromMatrixPosition(
      getNodeWorld(skin.joints[jointNames.indexOf('DEF-upper_arm_L')]),
    );
    const elbowL = new THREE.Vector3().setFromMatrixPosition(
      getNodeWorld(skin.joints[jointNames.indexOf('DEF-forearm_L')]),
    );
    const wristL = new THREE.Vector3().setFromMatrixPosition(
      getNodeWorld(skin.joints[jointNames.indexOf('DEF-hand_L')]),
    );

    const fingerNames = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
    const fingerBonePositions = new Map<string, THREE.Vector3>();
    for (const side of ['L', 'R'] as const) {
      for (const f of fingerNames) {
        for (const lvl of ['01', '02', '03'] as const) {
          const bName = `DEF-${f}_${lvl}_${side}`;
          const jIdx = jointNames.indexOf(bName);
          if (jIdx >= 0) {
            fingerBonePositions.set(
              bName,
              new THREE.Vector3().setFromMatrixPosition(getNodeWorld(skin.joints[jIdx])),
            );
          }
        }
      }
    }

    const uaVec = elbowL.clone().sub(shoulderL);
    const faVec = wristL.clone().sub(elbowL);
    const uaLen = uaVec.length();
    const faLen = faVec.length();
    const uaDir = uaVec.clone().normalize();
    const faDir = faVec.clone().normalize();
    let bicepsDia = 0;
    let distalUaDia = 0;
    let forearm25Dia = 0;
    let bicepsSum = 0;
    let bicepsN = 0;
    let distalUaSum = 0;
    let distalUaN = 0;
    let forearm25Sum = 0;
    let forearm25N = 0;

    // Compute chin-to-crown head height from vertices weighted > 0.5 to DEF-head,
    // plus weighted vertex centroids for the 10 middle finger phalanges (02).
    let headHeightY = 0;
    const maxMidPhalanxOffset = { value: 0, worstBone: '' };
    const headIdx = jointNames.indexOf('DEF-head');
    const midPhalanxJoints = new Map<number, string>();
    for (const side of ['L', 'R'] as const) {
      for (const f of fingerNames) {
        const bName = `DEF-${f}_02_${side}`;
        const jIdx = jointNames.indexOf(bName);
        if (jIdx >= 0) midPhalanxJoints.set(jIdx, bName);
      }
    }
    const phalanxSums = new Map<number, { sum: THREE.Vector3; weight: number }>();
    for (const jIdx of midPhalanxJoints.keys()) {
      phalanxSums.set(jIdx, { sum: new THREE.Vector3(), weight: 0 });
    }
    const prim = bodyMesh.primitives[0] as {
      attributes: {
        POSITION: number;
        JOINTS_0?: number;
        WEIGHTS_0?: number;
      };
    };
    if (
      prim.attributes.JOINTS_0 !== undefined &&
      prim.attributes.WEIGHTS_0 !== undefined
    ) {
      const readVecBytes = (accIdx: number) => {
        const acc = gltf.accessors[accIdx];
        const bv = gltf.bufferViews[acc.bufferView];
        const stride = bv.extensions?.EXT_meshopt_compression?.byteStride ?? 0;
        const bytes = decodeBufferView(acc.bufferView);
        return {
          acc,
          dv: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
          stride,
          offset: acc.byteOffset ?? 0,
        };
      };
      const posR = readVecBytes(prim.attributes.POSITION);
      const jntR = readVecBytes(prim.attributes.JOINTS_0);
      const wgtR = readVecBytes(prim.attributes.WEIGHTS_0);
      const pStride = posR.stride || (posR.acc.componentType === 5122 ? 8 : 12);
      const jStride = jntR.stride || (jntR.acc.componentType === 5121 ? 4 : 8);
      const wStride = wgtR.stride || (wgtR.acc.componentType === 5121 ? 4 : wgtR.acc.componentType === 5123 ? 8 : 16);
      const vTmp = new THREE.Vector3();
      let hMin = Infinity;
      let hMax = -Infinity;
      for (let i = 0; i < posR.acc.count; i++) {
        const po = posR.offset + i * pStride;
        const x =
          posR.acc.componentType === 5122
            ? posR.dv.getInt16(po, true) * scaleY
            : posR.dv.getFloat32(po, true);
        const y =
          posR.acc.componentType === 5122
            ? posR.dv.getInt16(po + 2, true) * scaleY
            : posR.dv.getFloat32(po + 4, true);
        const z =
          posR.acc.componentType === 5122
            ? posR.dv.getInt16(po + 4, true) * scaleY
            : posR.dv.getFloat32(po + 8, true);
        vTmp.set(x, y, z).applyMatrix4(meshToWorld);

        const jo = jntR.offset + i * jStride;
        const wo = wgtR.offset + i * wStride;
        let hw = 0;
        for (let k = 0; k < 4; k++) {
          const j =
            jntR.acc.componentType === 5121
              ? jntR.dv.getUint8(jo + k)
              : jntR.dv.getUint16(jo + k * 2, true);
          const w =
            wgtR.acc.componentType === 5121
              ? wgtR.dv.getUint8(wo + k) / 255
              : wgtR.acc.componentType === 5123
                ? wgtR.dv.getUint16(wo + k * 2, true) / 65535
                : wgtR.dv.getFloat32(wo + k * 4, true);
          if (j === headIdx) hw += w;
          const accEntry = phalanxSums.get(j);
          if (accEntry && w > 0.05) {
            accEntry.sum.addScaledVector(vTmp, w);
            accEntry.weight += w;
          }
        }
        if (hw > 0.5) {
          if (vTmp.y < hMin) hMin = vTmp.y;
          if (vTmp.y > hMax) hMax = vTmp.y;
        }
        if (vTmp.x > shoulderL.x + 0.02) {
          const dUa = vTmp.clone().sub(shoulderL);
          const projUa = dUa.dot(uaDir);
          const dFa = vTmp.clone().sub(elbowL);
          const projFa = dFa.dot(faDir);
          if (projFa < 0.005) {
            if (Math.abs(projUa - 0.55 * uaLen) < 0.012) {
              bicepsSum += Math.sqrt(Math.max(0, dUa.lengthSq() - projUa * projUa)) * 2;
              bicepsN++;
            }
            if (Math.abs(projUa - 0.92 * uaLen) < 0.012) {
              distalUaSum += Math.sqrt(Math.max(0, dUa.lengthSq() - projUa * projUa)) * 2;
              distalUaN++;
            }
          }
          if (Math.abs(projFa - 0.25 * faLen) < 0.012) {
            forearm25Sum += Math.sqrt(Math.max(0, dFa.lengthSq() - projFa * projFa)) * 2;
            forearm25N++;
          }
        }
      }
      if (bicepsN > 0) bicepsDia = bicepsSum / bicepsN;
      if (distalUaN > 0) distalUaDia = distalUaSum / distalUaN;
      if (forearm25N > 0) forearm25Dia = forearm25Sum / forearm25N;
      if (Number.isFinite(hMin) && Number.isFinite(hMax)) {
        headHeightY = hMax - hMin;
      }
      for (const [jIdx, bName] of midPhalanxJoints.entries()) {
        const entry = phalanxSums.get(jIdx)!;
        const pos02 = fingerBonePositions.get(bName);
        const pos03 = fingerBonePositions.get(bName.replace('_02_', '_03_'));
        if (entry.weight > 0 && pos02 && pos03) {
          const centroid = entry.sum.clone().divideScalar(entry.weight);
          const mid = pos02.clone().add(pos03).multiplyScalar(0.5);
          const dist = mid.distanceTo(centroid);
          if (dist > maxMidPhalanxOffset.value) {
            maxMidPhalanxOffset.value = dist;
            maxMidPhalanxOffset.worstBone = bName;
          }
        }
      }
    }

    // Measure left bare-foot length (x > 0.02, below ankle + 1.5 cm)
    let bareFootLen = 0;
    {
      const posAccF = gltf.accessors[prim.attributes.POSITION];
      const bvF = gltf.bufferViews[posAccF.bufferView];
      const strideF =
        bvF.extensions?.EXT_meshopt_compression?.byteStride ??
        (posAccF.componentType === 5122 ? 8 : 12);
      const bytesF = decodeBufferView(posAccF.bufferView);
      const dvF = new DataView(bytesF.buffer, bytesF.byteOffset, bytesF.byteLength);
      const offF = posAccF.byteOffset ?? 0;
      const vTmp = new THREE.Vector3();
      let fMinZ = Infinity;
      let fMaxZ = -Infinity;
      for (let i = 0; i < posAccF.count; i++) {
        const po = offF + i * strideF;
        const x =
          posAccF.componentType === 5122
            ? dvF.getInt16(po, true) * scaleY
            : dvF.getFloat32(po, true);
        const y =
          posAccF.componentType === 5122
            ? dvF.getInt16(po + 2, true) * scaleY
            : dvF.getFloat32(po + 4, true);
        const z =
          posAccF.componentType === 5122
            ? dvF.getInt16(po + 4, true) * scaleY
            : dvF.getFloat32(po + 8, true);
        vTmp.set(x, y, z).applyMatrix4(meshToWorld);
        if (vTmp.x > 0.02 && vTmp.y < ankleL.y + 0.015) {
          if (vTmp.z < fMinZ) fMinZ = vTmp.z;
          if (vTmp.z > fMaxZ) fMaxZ = vTmp.z;
        }
      }
      if (Number.isFinite(fMinZ) && Number.isFinite(fMaxZ)) {
        bareFootLen = fMaxZ - fMinZ;
      }
    }

    // Measure left road-shoe outer length (x > 0.02 across all primitives)
    let shoeLen = 0;
    const shoeMeshIdx = gltf.meshes.findIndex((m) => m.name?.includes('Shoes'));
    if (shoeMeshIdx >= 0) {
      const shoeMesh = gltf.meshes[shoeMeshIdx];
      const shoeNode = gltf.nodes.find((n) => n.mesh === shoeMeshIdx)!;
      const sSkin = gltf.skins[shoeNode.skin ?? 0];
      const sJointNames = sSkin.joints.map((j) => gltf.nodes[j]?.name ?? '');
      const sIbmAcc = gltf.accessors[sSkin.inverseBindMatrices!];
      const sIbmBytes = decodeBufferView(sIbmAcc.bufferView);
      const sIbmView = new DataView(
        sIbmBytes.buffer,
        sIbmBytes.byteOffset,
        sIbmBytes.byteLength,
      );
      const sIbmOff = sIbmAcc.byteOffset ?? 0;
      const sPIdx = Math.max(0, sJointNames.indexOf('DEF-pelvis'));
      const sArr = new Array<number>(16);
      for (let k = 0; k < 16; k++) {
        sArr[k] = sIbmView.getFloat32(sIbmOff + (sPIdx * 16 + k) * 4, true);
      }
      const shoeToWorld = getNodeWorld(sSkin.joints[sPIdx]).multiply(
        new THREE.Matrix4().fromArray(sArr),
      );
      const vTmp = new THREE.Vector3();
      let sMinZ = Infinity;
      let sMaxZ = -Infinity;
      for (const sPrim of shoeMesh.primitives) {
        const sAcc = gltf.accessors[sPrim.attributes.POSITION];
        const sBv = gltf.bufferViews[sAcc.bufferView];
        const sStride =
          sBv.extensions?.EXT_meshopt_compression?.byteStride ??
          (sAcc.componentType === 5122 ? 8 : 12);
        const sBytes = decodeBufferView(sAcc.bufferView);
        const sDv = new DataView(sBytes.buffer, sBytes.byteOffset, sBytes.byteLength);
        const sOff = sAcc.byteOffset ?? 0;
        const sScale = sAcc.componentType === 5122 && sAcc.normalized ? 1 / 32767 : 1;
        for (let i = 0; i < sAcc.count; i++) {
          const po = sOff + i * sStride;
          const x =
            sAcc.componentType === 5122
              ? sDv.getInt16(po, true) * sScale
              : sDv.getFloat32(po, true);
          const y =
            sAcc.componentType === 5122
              ? sDv.getInt16(po + 2, true) * sScale
              : sDv.getFloat32(po + 4, true);
          const z =
            sAcc.componentType === 5122
              ? sDv.getInt16(po + 4, true) * sScale
              : sDv.getFloat32(po + 8, true);
          vTmp.set(x, y, z).applyMatrix4(shoeToWorld);
          if (vTmp.x > 0.02) {
            if (vTmp.z < sMinZ) sMinZ = vTmp.z;
            if (vTmp.z > sMaxZ) sMaxZ = vTmp.z;
          }
        }
      }
      if (Number.isFinite(sMinZ) && Number.isFinite(sMaxZ)) {
        shoeLen = sMaxZ - sMinZ;
      }
    }

    return {
      gltf,
      bodyMesh,
      jointNames,
      heightY,
      thighLen: hipL.distanceTo(kneeL),
      shinLen: kneeL.distanceTo(ankleL),
      upperArmLen: shoulderL.distanceTo(elbowL),
      forearmLen: elbowL.distanceTo(wristL),
      bicepsDia,
      distalUaDia,
      forearm25Dia,
      headHeightY,
      bareFootLen,
      shoeLen,
      fingerBonePositions,
      maxMidPhalanxOffset,
    };
  };

  it.each([
    {
      label: 'male',
      relPath: 'public/models/cyclist/male-cyclist.glb',
      minHeight: 1.78,
      maxHeight: 1.82,
      minBareFootLen: 0.266,
      maxBareFootLen: 0.276,
      minShoeLen: 0.28,
      maxShoeLen: 0.29,
      minUpperArmLen: 0.287,
      maxUpperArmLen: 0.295,
      minForearmLen: 0.253,
      maxForearmLen: 0.261,
      minDistalUaRatio: 0.76,
      requiredMaterials: ['Mat_Socks'],
    },
    {
      label: 'female',
      relPath: 'public/models/cyclist/female-cyclist.glb',
      minHeight: 1.635,
      maxHeight: 1.665,
      maxHeadHeight: 0.225,
      minHeadHeight: 0.195,
      minBareFootLen: 0.235,
      maxBareFootLen: 0.245,
      minShoeLen: 0.249,
      maxShoeLen: 0.259,
      minUpperArmLen: 0.258,
      maxUpperArmLen: 0.266,
      minForearmLen: 0.227,
      maxForearmLen: 0.235,
      minDistalUaRatio: 0.82,
      minLegSum: 0.79,
      maxLegSum: 0.801,
      requiredMaterials: [
        'Mat_Jersey_Alpecin_Denim',
        'Mat_Jersey_White',
        'Mat_Jersey_Crimson',
        'Mat_BibShorts',
        'Mat_Socks',
        'Mat_Shoe_Upper',
        'Mat_Helmet_Shell',
        'Mat_Eyewear_Lens_PrizmRuby',
        'Mat_Hair',
        'Mat_HairTie',
      ],
    },
  ])(
    'ships $label cyclist GLB compressed with meshopt + WebP, expected height, 51 joints, thigh > shin, and 9 muscle morph targets',
    async ({
      relPath,
      minHeight,
      maxHeight,
      minHeadHeight,
      maxHeadHeight,
      minBareFootLen,
      maxBareFootLen,
      minShoeLen,
      maxShoeLen,
      minUpperArmLen,
      maxUpperArmLen,
      minForearmLen,
      maxForearmLen,
      minDistalUaRatio,
      minLegSum,
      maxLegSum,
      requiredMaterials,
    }) => {
      const {
        gltf,
        bodyMesh,
        jointNames,
        heightY,
        thighLen,
        shinLen,
        upperArmLen,
        forearmLen,
        bicepsDia,
        distalUaDia,
        forearm25Dia,
        headHeightY,
        bareFootLen,
        shoeLen,
        fingerBonePositions,
        maxMidPhalanxOffset,
      } = await inspectCompressedCyclistGlb(relPath);

      expect(gltf.extensionsUsed).toContain('EXT_meshopt_compression');
      expect(gltf.extensionsUsed).toContain('EXT_texture_webp');
      for (const matName of requiredMaterials) {
        expect(gltf.materials.some((m) => m.name === matName), `missing ${matName}`).toBe(true);
      }

      expect(jointNames).toHaveLength(51);
      expect(jointNames).toContain('DEF-forearm_twist_L');
      expect(jointNames).toContain('DEF-forearm_twist_R');

      const targetNames = bodyMesh.extras?.targetNames ?? [];
      for (const key of [
        'quadR',
        'quadL',
        'hamR',
        'hamL',
        'calfContractR',
        'calfContractL',
        'armFlexR',
        'armFlexL',
        'breath',
      ]) {
        expect(targetNames, `missing morph target ${key}`).toContain(key);
      }
      expect(bodyMesh.primitives[0].targets).toHaveLength(9);

      expect(heightY).toBeGreaterThanOrEqual(minHeight);
      expect(heightY).toBeLessThanOrEqual(maxHeight);
      expect(thighLen).toBeGreaterThan(shinLen);
      expect(upperArmLen).toBeGreaterThanOrEqual(minUpperArmLen);
      expect(upperArmLen).toBeLessThanOrEqual(maxUpperArmLen);
      expect(forearmLen).toBeGreaterThanOrEqual(minForearmLen);
      expect(forearmLen).toBeLessThanOrEqual(maxForearmLen);
      if (minLegSum !== undefined && maxLegSum !== undefined) {
        expect(thighLen + shinLen).toBeGreaterThanOrEqual(minLegSum);
        expect(thighLen + shinLen).toBeLessThanOrEqual(maxLegSum);
      }

      // Guard against pinched thin elbow & overly thick forearm belly
      expect(bicepsDia).toBeGreaterThan(0.05);
      expect(distalUaDia / bicepsDia).toBeGreaterThanOrEqual(minDistalUaRatio);
      expect(forearm25Dia).toBeLessThan(bicepsDia);
      expect(forearm25Dia).toBeLessThanOrEqual(distalUaDia * 1.04);
      if (minHeadHeight !== undefined && maxHeadHeight !== undefined) {
        expect(headHeightY).toBeGreaterThanOrEqual(minHeadHeight);
        expect(headHeightY).toBeLessThanOrEqual(maxHeadHeight);
      }
      expect(bareFootLen).toBeGreaterThanOrEqual(minBareFootLen);
      expect(bareFootLen).toBeLessThanOrEqual(maxBareFootLen);
      expect(shoeLen).toBeGreaterThanOrEqual(minShoeLen);
      expect(shoeLen).toBeLessThanOrEqual(maxShoeLen);

      // Guard against inverted or skin-detached finger bones across both hands
      expect(fingerBonePositions.size).toBe(30);
      for (const side of ['L', 'R'] as const) {
        for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky'] as const) {
          const p1 = fingerBonePositions.get(`DEF-${f}_01_${side}`)!;
          const p2 = fingerBonePositions.get(`DEF-${f}_02_${side}`)!;
          const p3 = fingerBonePositions.get(`DEF-${f}_03_${side}`)!;
          expect(p2.y, `DEF-${f}_01_${side} inverted upward`).toBeLessThan(p1.y);
          expect(p3.y, `DEF-${f}_02_${side} inverted upward`).toBeLessThan(p2.y);
        }
      }
      expect(
        maxMidPhalanxOffset.value,
        `middle phalanx bone-to-mesh offset exceeded on ${maxMidPhalanxOffset.worstBone}`,
      ).toBeLessThan(0.008);
    },
  );
});
