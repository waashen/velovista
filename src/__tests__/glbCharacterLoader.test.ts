import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createRiderPoseBlendState, solveRiderPose } from '../core/dynamics/riderPose';
import { resolveRiderStyle } from '../data/riderStyles';
import { createCyclistRig3D } from '../engine3d/cyclist/createCyclistRig3D';
import { exportCyclistRigToGlb, loadGlbCharacter } from '../engine3d/cyclist/glbCharacterLoader';
import {
  createGlbHumanoidDriver,
  mapHumanoidBones,
} from '../engine3d/cyclist/humanoidBoneDriver';

const BB = { x: 0, y: 0.275, z: -0.08 };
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

    const styleIds = ['power-climber', 'aero-bullet', 'pure-sprinter', 'gc-allrounder'] as const;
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

    // Tall GC All-Rounder rescales taller than Power Climber without rebuilding driver
    expect(scaleByStyle.get('gc-allrounder')!).toBeGreaterThan(scaleByStyle.get('power-climber')!);

    // Aero Bullet sits visibly lower in neck (> 3 cm) and right elbow (> 5 cm) than Power Climber
    expect(cruiseMetrics.get('power-climber')!.neckY - cruiseMetrics.get('aero-bullet')!.neckY).toBeGreaterThan(0.03);
    expect(cruiseMetrics.get('power-climber')!.elbowY - cruiseMetrics.get('aero-bullet')!.elbowY).toBeGreaterThan(0.05);

    // Pure Sprinter flares right elbow wider than Aero Bullet
    expect(cruiseMetrics.get('pure-sprinter')!.elbowAbsX).toBeGreaterThan(
      cruiseMetrics.get('aero-bullet')!.elbowAbsX,
    );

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

    const rigB = createCyclistRig3D({ role: 'player', style: resolveRiderStyle('gc-allrounder') });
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
});
