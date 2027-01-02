import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  COASTAL_WATER_Y,
  EZ_TREE_SPECIES,
  GRAPHICS_QUALITY_PRESETS,
  LOD_DISTANCE_PRESETS,
  REGIONAL_FLORA_SPECIES,
  RIDER_SHADOW_LAYER,
  ROAD_PATTERN_TILES,
  ROAD_TILE_LENGTH_M,
  SHADOW_SOFTNESS_PRESETS,
  WORLD_SHADOW_LAYER,
  WHEEL_OUTER_RADIUS_M,
  applyDualCrispRiderShadowShader,
  applyTerrainAntiTilingShader,
  buildCoastalOceanMesh,
  buildMountainHorizon,
  buildRoadSurfaceDecal,
  buildRoadsideDelineator,
  buildSceneryProp,
  buildVolumetricSunRig,
  computeCameraWindowStartM,
  createCameraRigState,
  createCyclistRig3D,
  createEzTreeTemplateCache,
  createGrassClumpGeometry,
  createGroundContactShadow,
  createTerrainDetailTexture,
  createVergeAccentGeometry,
  disposeEzTreeTemplateCache,
  disposeObject3D,
  evaluateRoadsideFloraVisibility,
  getRegionalAccentPalette,
  getRegionalAccentTexture,
  getRegionalGrassPalette,
  getRegionalGrassTexture,
  getTerrainDetailTexture,
  getThemeFloraDensityConfig,
  sampleTerrainColor,
  sampleTerrainOffsetY,
  updateStageCamera,
  wrapPropWithLod,
} from '../engine3d';
import {
  APPAREL_CATALOG,
  BIKE_CATALOG,
  WHEELSET_CATALOG,
  resolveLoadout,
} from '../data/garageCatalog';

describe('3D cyclist engine, kinematics & disposal', () => {
  it('builds, animates (seated & standing), and disposes 3D cyclist rigs without NaNs', () => {
    const player = createCyclistRig3D({ role: 'player' });
    const holo = createCyclistRig3D({ role: 'ghost', ghostStyle: 'holoreplay' });
    const robo = createCyclistRig3D({ role: 'ghost', ghostStyle: 'robopacer' });

    for (const rig of [player, holo, robo]) {
      expect(rig.root.children.length).toBeGreaterThan(0);
      rig.update(0.016, {
        crankAngle: 1.2,
        wheelAngle: 4.5,
        cadenceRpm: 88,
        powerW: 180,
        ftpW: 220,
        gradePct: 2,
        leanRad: -0.08,
        drafting: false,
        elapsedTime: 1.0,
      });
      rig.update(0.25, {
        crankAngle: 2.6,
        wheelAngle: 12.0,
        cadenceRpm: 96,
        powerW: 360,
        ftpW: 220,
        gradePct: 9.5,
        leanRad: 0.12,
        drafting: true,
        elapsedTime: 1.25,
      });

      rig.root.traverse((obj) => {
        expect(Number.isFinite(obj.position.x)).toBe(true);
        expect(Number.isFinite(obj.position.y)).toBe(true);
        expect(Number.isFinite(obj.position.z)).toBe(true);
      });

      rig.dispose();
    }
  });

  it('pedals forward (down at front, up at rear) and rotates both wheels 1:1', () => {
    const rig = createCyclistRig3D({ role: 'player' });
    const shoeR = rig.root.getObjectByName('shoeRight')!;
    const frontWheel = rig.root.getObjectByName('frontWheel')!;
    const rearWheel = rig.root.getObjectByName('rearWheel')!;

    const baseState = {
      wheelAngle: 0.5,
      cadenceRpm: 88,
      powerW: 180,
      ftpW: 220,
      gradePct: 0,
      leanRad: 0,
      drafting: false,
      elapsedTime: 1.0,
    };

    rig.update(0.016, { ...baseState, crankAngle: Math.PI / 2 });
    const frontY1 = shoeR.position.y;
    rig.update(0.016, { ...baseState, crankAngle: Math.PI / 2 + 0.12 });
    expect(shoeR.position.y).toBeLessThan(frontY1);

    rig.update(0.016, { ...baseState, crankAngle: (3 * Math.PI) / 2 });
    const rearY1 = shoeR.position.y;
    rig.update(0.016, { ...baseState, crankAngle: (3 * Math.PI) / 2 + 0.12 });
    expect(shoeR.position.y).toBeGreaterThan(rearY1);

    expect(WHEEL_OUTER_RADIUS_M).toBeCloseTo(0.339, 3);
    const fullCircumferenceM = 2 * Math.PI * WHEEL_OUTER_RADIUS_M;
    rig.update(0.016, {
      ...baseState,
      crankAngle: 0,
      wheelAngle: fullCircumferenceM / WHEEL_OUTER_RADIUS_M,
    });
    expect(frontWheel.rotation.x).toBeCloseTo(Math.PI * 2, 5);
    expect(rearWheel.rotation.x).toBeCloseTo(Math.PI * 2, 5);

    rig.dispose();
  });

  it('builds, animates, and disposes every Garage bike, wheelset, and apparel variant cleanly', () => {
    const variantCount = Math.max(
      BIKE_CATALOG.length,
      WHEELSET_CATALOG.length,
      APPAREL_CATALOG.length,
    );
    for (let i = 0; i < variantCount; i++) {
      const bike = BIKE_CATALOG[i % BIKE_CATALOG.length];
      const wheelset = WHEELSET_CATALOG[i % WHEELSET_CATALOG.length];
      const apparel = APPAREL_CATALOG[i % APPAREL_CATALOG.length];
      const rig = createCyclistRig3D({ role: 'player', bike, wheelset, apparel });
      rig.update(0.016, {
        crankAngle: 0.9,
        wheelAngle: 2.3,
        cadenceRpm: 88,
        powerW: 200,
        ftpW: 220,
        gradePct: 3,
        leanRad: 0.04,
        drafting: false,
        elapsedTime: 0.5,
      });
      rig.root.traverse((obj) => {
        expect(Number.isFinite(obj.position.x)).toBe(true);
        expect(Number.isFinite(obj.position.y)).toBe(true);
        expect(Number.isFinite(obj.position.z)).toBe(true);
      });
      if (i === 0) {
        let meshCount = 0;
        rig.root.updateMatrixWorld(true);
        rig.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.BufferGeometry) {
            meshCount += 1;
            const posAttr = obj.geometry.attributes.position;
            if (posAttr) {
              for (let j = 0; j < posAttr.array.length; j++) {
                expect(Number.isFinite(posAttr.array[j])).toBe(true);
              }
            }
            const normAttr = obj.geometry.attributes.normal;
            if (normAttr) {
              for (let j = 0; j < normAttr.array.length; j++) {
                expect(Number.isFinite(normAttr.array[j])).toBe(true);
              }
            }
          }
        });
        expect(meshCount).toBeGreaterThan(40);
      }
      rig.dispose();
    }

    const fallback = resolveLoadout({
      bikeId: 'unknown',
      wheelsetId: 'unknown',
      apparelId: 'unknown',
    });
    expect(fallback.bike.id).toBe(BIKE_CATALOG[0].id);
    expect(fallback.wheelset.id).toBe(WHEELSET_CATALOG[0].id);
    expect(fallback.apparel.id).toBe(APPAREL_CATALOG[0].id);
  });

  it('exhibits pro biomechanics across flat, seated climb, standing sprint, and cornering descent tuck', () => {
    const pogi = resolveLoadout({
      bikeId: 'velo-aero-rs',
      wheelsetId: 'aero-4556-pro',
      apparelId: 'midnight-stealth',
    });
    const rig = createCyclistRig3D({ role: 'player', ...pogi });

    const postures = [
      { crankAngle: 0.4, wheelAngle: 1, cadenceRpm: 90, powerW: 210, ftpW: 250, gradePct: 0, leanRad: 0, drafting: false, elapsedTime: 0.5 },
      { crankAngle: 1.1, wheelAngle: 3, cadenceRpm: 80, powerW: 260, ftpW: 250, gradePct: 6, leanRad: 0.04, drafting: false, elapsedTime: 1.2 },
      { crankAngle: 2.0, wheelAngle: 5, cadenceRpm: 88, powerW: 410, ftpW: 250, gradePct: 10, leanRad: -0.05, drafting: false, elapsedTime: 2.0 },
      { crankAngle: 2.8, wheelAngle: 12, cadenceRpm: 0, powerW: 0, ftpW: 250, gradePct: -8, leanRad: 0.2, drafting: true, elapsedTime: 3.0 },
    ];

    for (const st of postures) {
      rig.update(0.35, st);
      rig.root.traverse((obj) => {
        expect(Number.isFinite(obj.position.x)).toBe(true);
        expect(Number.isFinite(obj.position.y)).toBe(true);
        expect(Number.isFinite(obj.position.z)).toBe(true);
        expect(Number.isFinite(obj.quaternion.x)).toBe(true);
        expect(Number.isFinite(obj.quaternion.y)).toBe(true);
        expect(Number.isFinite(obj.quaternion.z)).toBe(true);
        expect(Number.isFinite(obj.quaternion.w)).toBe(true);
      });
    }

    // On -8% cornering descent (leanRad = +0.2), head must counter-roll & turn into the apex
    expect(rig.headAnchor.rotation.z).toBeLessThan(0);
    expect(rig.headAnchor.rotation.y).toBeLessThan(0);

    rig.dispose();
  });

  it('builds finite sculpted head, helmet, and shield eyewear for player and ghost rigs', () => {
    const configs = [
      { role: 'player' as const, apparel: APPAREL_CATALOG[0] },
      { role: 'ghost' as const, ghostStyle: 'holoreplay' as const },
      { role: 'ghost' as const, ghostStyle: 'robopacer' as const },
    ];

    for (const cfg of configs) {
      const rig = createCyclistRig3D(cfg);
      let headMeshCount = 0;
      const groupsToCheck = [
        rig.headAnchor,
        ...(rig.apparel ? [rig.apparel.helmet, rig.apparel.eyewear] : []),
      ];

      for (const grp of groupsToCheck) {
        grp.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.BufferGeometry) {
            headMeshCount += 1;
            const posAttr = obj.geometry.attributes.position;
            if (posAttr) {
              for (let i = 0; i < posAttr.array.length; i++) {
                expect(Number.isFinite(posAttr.array[i])).toBe(true);
              }
              // Hair cap must stay strictly on the rear of the skull (never covering the face!)
              if (obj.name === 'riderHair') {
                for (let i = 0; i < posAttr.count; i++) {
                  expect(posAttr.getZ(i)).toBeLessThan(0.02);
                }
              }
            }
            const normAttr = obj.geometry.attributes.normal;
            if (normAttr) {
              for (let i = 0; i < normAttr.array.length; i++) {
                expect(Number.isFinite(normAttr.array[i])).toBe(true);
              }
            }
          }
        });
      }
      expect(headMeshCount).toBeGreaterThanOrEqual(20);
      rig.dispose();
    }
  });

  it('orients all sculpted head, helmet, torso, limb, and garment normals strictly outward', () => {
    for (const apparelId of [APPAREL_CATALOG[0].id]) {
      const loadout = resolveLoadout({
        bikeId: 'velo-aero-rs',
        wheelsetId: 'aero-4556-pro',
        apparelId,
      });
      const rig = createCyclistRig3D({ role: 'player', ...loadout });

      const radialOutwardMeanDot = (mesh: THREE.Mesh, mode: 'sphere' | 'limbY' | 'torsoZ'): number => {
        const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
        const norm = mesh.geometry.attributes.normal as THREE.BufferAttribute;
        const si = mesh.geometry.attributes.skinIndex as THREE.BufferAttribute | undefined;
        let sum = 0;
        let count = 0;
        const v = new THREE.Vector3();
        const n = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i);
          n.fromBufferAttribute(norm, i);
          if (mode === 'sphere') {
            if (v.lengthSq() < 1e-6) continue;
            v.normalize();
          } else if (mode === 'limbY') {
            if (Math.abs(n.y) > 0.9) continue;
            v.y = 0;
            if (v.lengthSq() < 1e-6) continue;
            v.normalize();
          } else {
            // Skip welded sleeve/arm/neck/head/pelvis/leg vertices (tested against their own frames)
            if (si) {
              const b0 = si.getX(i);
              const b1 = si.getY(i);
              const b2 = si.getZ(i);
              const b3 = si.getW(i);
              if (b0 >= 3 || b1 >= 3 || b2 >= 3 || b3 >= 3) continue;
            }
            if (v.y < 0.01 && v.z < 0.07) continue;
            if (Math.abs(n.z) > 0.92 && Math.abs(n.x) < 0.15) continue;
            const u = Math.max(0, Math.min(1, v.z / 0.475));
            const cy = 0.245 * u + Math.sin(u * Math.PI) * 0.044;
            const cz = 0.475 * u - Math.sin(u * Math.PI) * 0.012;
            v.set(v.x, v.y - cy, v.z - cz);
            if (v.lengthSq() < 1e-6) continue;
            v.normalize();
          }
          sum += n.dot(v);
          count += 1;
        }
        return count > 0 ? sum / count : 0;
      };

      const checks: Array<[string, 'sphere' | 'limbY' | 'torsoZ']> = [
        ['helmetOuterShell', 'sphere'],
        ['bodyTorso', 'torsoZ'],
        ['jerseyShell', 'torsoZ'],
        ['bibShortsShell', 'torsoZ'],
        ['sockRight', 'limbY'],
        ['sockLeft', 'limbY'],
      ];

      // Dedicated thigh outward-normal check for unified 5-bone bibShortsShell
      const bibShortsMesh = rig.apparel!.shorts.getObjectByName('bibShortsShell') as THREE.SkinnedMesh;
      const bPos = bibShortsMesh.geometry.attributes.position as THREE.BufferAttribute;
      const bNorm = bibShortsMesh.geometry.attributes.normal as THREE.BufferAttribute;
      const bSI = bibShortsMesh.geometry.attributes.skinIndex as THREE.BufferAttribute;
      const legDir = new THREE.Vector3(0, -0.92, -0.39).normalize();
      for (const hb of [3, 4]) {
        const inv = new THREE.Matrix4().copy(bibShortsMesh.skeleton.boneInverses[hb]).invert();
        const hipPt = new THREE.Vector3().setFromMatrixPosition(inv);
        const legAxis = legDir.clone().multiplyScalar(0.405);
        let lSum = 0;
        let lCount = 0;
        const lv = new THREE.Vector3();
        const ln = new THREE.Vector3();
        const lc = new THREE.Vector3();
        for (let i = 0; i < bPos.count; i++) {
          if (bSI.getX(i) !== hb) continue;
          lv.fromBufferAttribute(bPos, i);
          ln.fromBufferAttribute(bNorm, i);
          const t = Math.max(0, Math.min(1, lv.clone().sub(hipPt).dot(legAxis) / legAxis.lengthSq()));
          lc.copy(hipPt).addScaledVector(legAxis, t);
          lv.sub(lc).normalize();
          lSum += ln.dot(lv);
          lCount += 1;
        }
        expect(lSum / lCount, `bibShortsShell hip bone ${hb} outward normals`).toBeGreaterThan(0.85);
      }

      for (const [name, mode] of checks) {
        const mesh = rig.root.getObjectByName(name) as THREE.Mesh | undefined;
        expect(mesh, `Missing mesh ${name} (${apparelId})`).toBeInstanceOf(THREE.Mesh);
        const meanDot = radialOutwardMeanDot(mesh!, mode);
        expect(
          meanDot,
          `Expected outward normals on ${name} (${apparelId}), got ${meanDot.toFixed(3)}`,
        ).toBeGreaterThan(0.7);
      }

      rig.dispose();
    }
  });

  it('builds visible articulated hood-grip hands and pebbled fingerless gloves above the brake hoods', () => {
    const loadout = resolveLoadout({
      bikeId: 'velo-aero-rs',
      wheelsetId: 'aero-4556-pro',
      apparelId: 'pro-raglan-navy',
    });
    const rig = createCyclistRig3D({ role: 'player', ...loadout });
    const countMeshes = (obj: THREE.Object3D): number => {
      let count = 0;
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh) count += 1;
      });
      return count;
    };

    const bodyTorso = rig.body!.getObjectByName('bodyTorso') as THREE.SkinnedMesh;
    const hSI = bodyTorso.geometry.attributes.skinIndex as THREE.BufferAttribute;

    for (const [side, boneIdx] of [
      ['Right', 19],
      ['Left', 20],
    ] as const) {
      const hand = rig.body!.getObjectByName(`hand${side}`)!;
      const handBone = rig.body!.getObjectByName(`bodyHand${side === 'Right' ? 'R' : 'L'}`)!;
      const glove = rig.apparel!.gloves.getObjectByName(`glove${side}`)!;
      expect(hand).toBeDefined();
      expect(handBone).toBeInstanceOf(THREE.Bone);
      expect(glove).toBeDefined();
      // Merged bare hand inside unified bodyTorso has hundreds of palm/finger/thumb vertices
      let handVerts = 0;
      for (let i = 0; i < hSI.count; i++) {
        if (hSI.getX(i) === boneIdx) handVerts += 1;
      }
      expect(handVerts).toBeGreaterThan(200);
      // Shell + pad + strap + collar + 4 finger stalls + thumb stall >= 6 meshes
      expect(countMeshes(glove)).toBeGreaterThanOrEqual(6);
      // Hands rest ON TOP of the hood ramp (hood center y = 0.864 on Size M dual-Y frame), never buried inside
      expect(hand.position.y).toBeGreaterThan(0.872);
      expect(glove.position.y).toBeCloseTo(hand.position.y, 4);
      expect(glove.position.z).toBeCloseTo(hand.position.z, 4);
    }

    rig.dispose();
  });

  it('strictly separates the anatomical cyclist body from wearable jersey, shorts, socks, shoes, gloves, helmet, and eyewear', () => {
    for (const apparelId of [APPAREL_CATALOG[0].id]) {
      const loadout = resolveLoadout({
        bikeId: 'velo-aero-rs',
        wheelsetId: 'aero-4556-pro',
        apparelId,
      });
      const rig = createCyclistRig3D({ role: 'player', ...loadout });

      expect(rig.body).toBeInstanceOf(THREE.Group);
      expect(rig.apparel).toBeDefined();
      const body = rig.body!;
      const apparel = rig.apparel!;

      // Collect all Mesh instances in body vs apparel subtrees
      const bodyMeshes = new Set<THREE.Mesh>();
      body.traverse((obj) => {
        if (obj instanceof THREE.Mesh) bodyMeshes.add(obj);
      });
      const apparelMeshes = new Set<THREE.Mesh>();
      apparel.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) apparelMeshes.add(obj);
      });

      // Single unified 21-bone skin SkinnedMesh inside body + hair/ears attachments
      const bodySkinnedMeshes: THREE.SkinnedMesh[] = [];
      for (const m of bodyMeshes) {
        if (m instanceof THREE.SkinnedMesh) bodySkinnedMeshes.push(m);
      }
      expect(bodySkinnedMeshes).toHaveLength(1);
      expect(bodySkinnedMeshes[0].name).toBe('bodyTorso');
      expect(bodySkinnedMeshes[0].skeleton.bones).toHaveLength(21);
      expect(apparelMeshes.size).toBeGreaterThan(30);

      // Zero shared mesh instances between body and apparel
      for (const mesh of bodyMeshes) {
        expect(apparelMeshes.has(mesh)).toBe(false);
      }

      // Complete canonical humanoid bones & trackers live inside body
      for (const part of ['bodyTorso', 'bodyHead', 'bodyNeck', 'bodyHipR', 'bodyHipL', 'bodyKneeR', 'bodyKneeL', 'bodyAnkleR', 'bodyAnkleL', 'bodyHandR', 'bodyHandL', 'footRight', 'footLeft', 'handRight', 'handLeft']) {
        expect(body.getObjectByName(part), `Body missing ${part}`).toBeDefined();
      }

      // Disjoint wearable categories live inside apparel (unified jerseyShell & bibShortsShell)
      expect(apparel.jersey.getObjectByName('jerseyShell')).toBeDefined();
      expect(apparel.jersey.getObjectByName('jerseyUpperArmR')).toBeInstanceOf(THREE.Bone);
      expect(apparel.jersey.getObjectByName('frontZipper')).toBeDefined();
      expect(apparel.jersey.getObjectByName('raceDossard')).toBeUndefined();
      expect(apparel.shorts.getObjectByName('bibShortsShell')).toBeInstanceOf(THREE.SkinnedMesh);
      expect(apparel.socks.getObjectByName('sockRight')).toBeDefined();
      expect(apparel.shoes.getObjectByName('shoeRight')).toBeDefined();
      expect(apparel.shoes.getObjectByName('shoeLeft')).toBeDefined();
      expect(apparel.gloves.getObjectByName('gloveRight')).toBeDefined();
      expect(apparel.helmet.getObjectByName('helmetOuterShell')).toBeDefined();
      expect(apparel.eyewear.getObjectByName('riderSunglasses')).toBeDefined();

      // Independent visibility toggling
      apparel.root.visible = false;
      apparel.helmet.visible = false;
      apparel.eyewear.visible = false;
      expect(body.visible).toBe(true);
      for (const mesh of bodyMeshes) {
        expect(mesh.visible).toBe(true);
      }
      apparel.root.visible = true;
      apparel.helmet.visible = true;
      apparel.eyewear.visible = true;
      body.visible = false;
      expect(apparel.root.visible).toBe(true);
      for (const mesh of apparelMeshes) {
        expect(mesh.visible).toBe(true);
      }

      rig.dispose();
    }
  });

  it('places a full sculpted racing saddle cleanly atop the seatpost on every frame style', () => {
    for (const bike of BIKE_CATALOG) {
      const rig = createCyclistRig3D({ role: 'player', bike });
      rig.root.updateMatrixWorld(true);
      const saddle = rig.root.getObjectByName('bikeSaddle') as THREE.Mesh | undefined;
      expect(saddle, `Missing bikeSaddle on ${bike.id}`).toBeInstanceOf(THREE.Mesh);

      const box = new THREE.Box3().setFromObject(saddle!);
      expect(box.min.y).toBeGreaterThan(0.93);
      expect(box.max.y).toBeLessThan(1.02);
      expect(box.max.z - box.min.z).toBeGreaterThan(0.22);
      expect(box.max.x - box.min.x).toBeGreaterThan(0.11);
      rig.dispose();
    }
  });

  it('locks both hands to the swaying handlebar hoods during out-of-the-saddle sprints with constant 2-bone arm IK lengths', () => {
    const loadout = resolveLoadout({
      bikeId: 'velo-aero-rs',
      wheelsetId: 'aero-4556-pro',
      apparelId: 'pro-raglan-navy',
    });
    const rig = createCyclistRig3D({ role: 'player', ...loadout });
    const bikeSwayGroup = rig.root.getObjectByName('bikeSwayGroup')!;
    const handR = rig.body!.getObjectByName('handRight')!;
    const handL = rig.body!.getObjectByName('handLeft')!;
    const shoulderR = rig.body!.getObjectByName('bodyUpperArmR')!;
    const elbowR = rig.body!.getObjectByName('bodyElbowR')!;

    let sawPosSway = false;
    let sawNegSway = false;
    const expectedHood = new THREE.Vector3();
    const actualHand = new THREE.Vector3();

    for (let i = 0; i < 8; i++) {
      const crankAngle = (i / 8) * Math.PI * 2;
      rig.update(0.35, {
        crankAngle,
        wheelAngle: i * 1.4,
        cadenceRpm: 96,
        powerW: 480,
        ftpW: 220,
        gradePct: 10,
        leanRad: 0,
        drafting: false,
        elapsedTime: i * 0.35,
      });
      rig.root.updateMatrixWorld(true);

      const roll = bikeSwayGroup.rotation.z;
      if (roll > 0.04) sawPosSway = true;
      if (roll < -0.04) sawNegSway = true;

      for (const [side, hand] of [
        [-1, handR],
        [1, handL],
      ] as const) {
        expectedHood.set(side * 0.193, 0.906, 0.5);
        bikeSwayGroup.localToWorld(expectedHood);
        hand.getWorldPosition(actualHand);
        expect(actualHand.distanceTo(expectedHood)).toBeLessThan(0.002);
      }

      // Check 2-bone arm IK preserves constant segment lengths across full sprint sway
      const ghWorld = new THREE.Vector3();
      const elWorld = new THREE.Vector3();
      const wrWorld = new THREE.Vector3();
      const wristR = rig.body!.getObjectByName('bodyWristR')!;
      shoulderR.getWorldPosition(ghWorld);
      elbowR.getWorldPosition(elWorld);
      wristR.getWorldPosition(wrWorld);
      expect(ghWorld.distanceTo(elWorld)).toBeCloseTo(0.33, 2);
      expect(elWorld.distanceTo(wrWorld)).toBeCloseTo(0.265, 2);
    }

    expect(sawPosSway).toBe(true);
    expect(sawNegSway).toBe(true);
    rig.dispose();
  });

  it('matches dual-Y aero Size M wheelbase and axle positions (978 mm WB)', () => {
    const loadout = resolveLoadout({
      bikeId: 'velo-aero-rs',
      wheelsetId: 'aero-4556-pro',
      apparelId: 'pro-raglan-navy',
    });
    const rig = createCyclistRig3D({ role: 'player', ...loadout });
    const rearWheel = rig.root.getObjectByName('rearWheel')!;
    const frontWheel = rig.root.getObjectByName('frontWheel')!;
    expect(rearWheel.position.z).toBeCloseTo(-0.482, 3);
    expect(frontWheel.position.z).toBeCloseTo(0.496, 3);
    expect(frontWheel.position.z - rearWheel.position.z).toBeCloseTo(0.978, 3);
    rig.dispose();
  });

  it('animates GPU relative muscle morph targets (position + normal) in 1:1 lockstep with clothing', () => {
    const loadout = resolveLoadout({
      bikeId: 'velo-aero-rs',
      wheelsetId: 'aero-4556-pro',
      apparelId: 'pro-raglan-navy',
    });
    const rig = createCyclistRig3D({ role: 'player', ...loadout });

    const bodyTorso = rig.root.getObjectByName('bodyTorso') as THREE.SkinnedMesh;
    const jerseyShell = rig.root.getObjectByName('jerseyShell') as THREE.SkinnedMesh;
    const bibShorts = rig.root.getObjectByName('bibShortsShell') as THREE.SkinnedMesh;
    const sockR = rig.root.getObjectByName('sockRight') as THREE.Mesh;

    for (const [mesh, minTargets] of [
      [bodyTorso, 13],
      [jerseyShell, 5],
      [bibShorts, 4],
      [sockR, 2],
    ] as const) {
      expect(mesh.geometry.morphTargetsRelative).toBe(true);
      expect(mesh.geometry.morphAttributes.position?.length).toBe(minTargets);
      expect(mesh.geometry.morphAttributes.normal?.length).toBe(minTargets);
    }

    // 3 o'clock power downstroke: right quad contraction (bodyTorso[5] / bibShorts[0]) peaks while ham stretch is zero
    rig.update(0.016, {
      crankAngle: Math.PI / 2,
      wheelAngle: 1.0,
      cadenceRpm: 90,
      powerW: 280,
      ftpW: 220,
      gradePct: 2,
      leanRad: 0,
      drafting: false,
      elapsedTime: 0.5,
    });
    expect(bodyTorso.morphTargetInfluences![5]).toBeGreaterThan(0.8);
    expect(bodyTorso.morphTargetInfluences![6]).toBe(0);
    expect(bibShorts.morphTargetInfluences![0]).toBeCloseTo(bodyTorso.morphTargetInfluences![5], 5);
    expect(sockR.morphTargetInfluences![0]).toBeCloseTo(bodyTorso.morphTargetInfluences![9], 5);

    // 9 o'clock recovery upstroke: quad relaxes while hamstring pull / quad stretch peaks
    rig.update(0.016, {
      crankAngle: (3 * Math.PI) / 2,
      wheelAngle: 2.0,
      cadenceRpm: 90,
      powerW: 280,
      ftpW: 220,
      gradePct: 2,
      leanRad: 0,
      drafting: false,
      elapsedTime: 0.9,
    });
    expect(bodyTorso.morphTargetInfluences![5]).toBe(0);
    expect(bodyTorso.morphTargetInfluences![6]).toBeGreaterThan(0.7);
    expect(bibShorts.morphTargetInfluences![1]).toBeCloseTo(bodyTorso.morphTargetInfluences![6], 5);

    rig.dispose();
  });

  it('models true ball-of-foot road shoe geometry, heel-up ankling, and locked sock-ankle continuity', () => {
    const loadout = resolveLoadout({
      bikeId: 'velo-aero-rs',
      wheelsetId: 'aero-4556-pro',
      apparelId: 'pro-raglan-navy',
    });
    const rig = createCyclistRig3D({ role: 'player', ...loadout });
    const shoeShellR = rig.apparel!.shoes.getObjectByName('shoeShellR') as THREE.Mesh;
    const shoeR = rig.apparel!.shoes.getObjectByName('shoeRight')!;
    const pedalR = rig.root.getObjectByName('pedalRight')!;
    const bodyAnkleR = rig.body!.getObjectByName('bodyAnkleR')!;
    const sockAnkleR = rig.apparel!.socks.getObjectByName('sockAnkleRight')!;

    expect(bodyAnkleR).toBeInstanceOf(THREE.Bone);
    expect(shoeShellR).toBeInstanceOf(THREE.Mesh);

    // Check outward normals relative to each longitudinal z-slice's true centroid
    for (const mesh of [shoeShellR]) {
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      const norm = mesh.geometry.attributes.normal as THREE.BufferAttribute;
      const sliceSumY = new Map<number, { x: number; y: number; count: number }>();
      for (let i = 0; i < pos.count; i++) {
        const key = Math.round(pos.getZ(i) * 1000);
        const cur = sliceSumY.get(key) ?? { x: 0, y: 0, count: 0 };
        cur.x += pos.getX(i);
        cur.y += pos.getY(i);
        cur.count += 1;
        sliceSumY.set(key, cur);
      }

      let sum = 0;
      let count = 0;
      const v = new THREE.Vector3();
      const n = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        n.fromBufferAttribute(norm, i);
        if (Math.abs(n.z) > 0.85) continue;
        const key = Math.round(v.z * 1000);
        const c = sliceSumY.get(key)!;
        v.set(v.x - c.x / c.count, v.y - c.y / c.count, 0);
        if (v.lengthSq() < 1e-6) continue;
        v.normalize();
        sum += n.dot(v);
        count += 1;
      }
      expect(sum / count, `Expected outward normals on ${mesh.name}`).toBeGreaterThan(0.75);
    }

    // Sleek realistic adult cycling shoe proportions: ~236mm length, heel behind cleat, ball at origin
    shoeShellR.geometry.computeBoundingBox();
    const sBox = shoeShellR.geometry.boundingBox!;
    expect(sBox.max.z - sBox.min.z).toBeGreaterThan(0.22);
    expect(sBox.max.z - sBox.min.z).toBeLessThan(0.25);
    expect(sBox.min.z).toBeLessThan(-0.15);
    expect(sBox.max.z).toBeGreaterThan(0.065);

    // Step 16 crank angles seated & standing climb: dynamic ~34° cleat rotation & locked pedal/ankle
    const expectedAnkle = new THREE.Vector3();
    for (const powerW of [200, 460]) {
      let minPitch = Infinity;
      let maxPitch = -Infinity;
      let pitchAtPower = 0;
      let pitchAtRecovery = 0;
      for (let i = 0; i < 16; i++) {
        const crankAngle = (i / 16) * Math.PI * 2;
        rig.update(0.25, {
          crankAngle,
          wheelAngle: i * 0.8,
          cadenceRpm: 92,
          powerW,
          ftpW: 220,
          gradePct: powerW > 300 ? 9 : 0,
          leanRad: 0,
          drafting: false,
          elapsedTime: i * 0.25,
        });
        minPitch = Math.min(minPitch, shoeR.rotation.x);
        maxPitch = Math.max(maxPitch, shoeR.rotation.x);
        if (i === 5) pitchAtPower = shoeR.rotation.x; // ~3:45 o'clock
        if (i === 12) pitchAtRecovery = shoeR.rotation.x; // 9 o'clock

        // Clipless pedal platform rotates cleanly with the shoe cleat
        expect(pedalR.rotation.x).toBeCloseTo(shoeR.rotation.x - crankAngle, 4);

        rig.root.updateMatrixWorld(true);
        const ankleWorld = new THREE.Vector3();
        bodyAnkleR.getWorldPosition(ankleWorld);
        expectedAnkle.set(0, 0.062, -0.124).applyEuler(shoeR.rotation).add(shoeR.position);
        expect(ankleWorld.distanceTo(expectedAnkle)).toBeLessThan(0.001);
        expect(sockAnkleR.position.distanceTo(expectedAnkle)).toBeLessThan(0.001);
      }
      expect(maxPitch - minPitch).toBeGreaterThan(0.5); // > 28.6° peak-to-peak dynamic cleat rotation
      expect(pitchAtPower).toBeLessThan(0.12); // heel drops strongly on power drive
      expect(pitchAtRecovery).toBeGreaterThan(0.45); // toe points sharply down on backstroke
    }

    rig.dispose();
  });

  it('transitions smoothly across all 6 Garage rider posture presets including climb-stand and off-bike stand', () => {
    const loadout = resolveLoadout({
      bikeId: 'velo-aero-rs',
      wheelsetId: 'aero-4556-pro',
      apparelId: 'pro-raglan-navy',
    });
    const rig = createCyclistRig3D({ role: 'player', ...loadout });
    const torso = rig.body!.getObjectByName('bodyTorsoPivot')!;
    const bikeSway = rig.root.getObjectByName('bikeSwayGroup')!;
    const head = rig.body!.getObjectByName('bodyHead')!;
    const shoeR = rig.apparel!.shoes.getObjectByName('shoeRight')!;
    const shoeL = rig.apparel!.shoes.getObjectByName('shoeLeft')!;

    const applyPreset = (
      posture: 'cruise' | 'climb' | 'climb-stand' | 'sprint' | 'tuck' | 'offbike',
      crankAngle: number = 0.6,
    ) => {
      rig.update(1.0, {
        crankAngle,
        wheelAngle: 0,
        cadenceRpm: posture === 'tuck' || posture === 'offbike' ? 0 : 88,
        powerW: posture === 'sprint' ? 760 : posture === 'climb-stand' ? 360 : posture === 'climb' ? 265 : 180,
        ftpW: 220,
        gradePct: posture === 'tuck' ? -8.5 : posture === 'climb-stand' ? 10.5 : posture === 'climb' ? 7.5 : 0,
        leanRad: 0,
        drafting: false,
        elapsedTime: 0.5,
        posture,
      });
      rig.root.updateMatrixWorld(true);
      rig.root.traverse((obj) => {
        expect(Number.isFinite(obj.position.x)).toBe(true);
        expect(Number.isFinite(obj.position.y)).toBe(true);
        expect(Number.isFinite(obj.position.z)).toBe(true);
        expect(Number.isFinite(obj.quaternion.x)).toBe(true);
        expect(Number.isFinite(obj.quaternion.y)).toBe(true);
        expect(Number.isFinite(obj.quaternion.z)).toBe(true);
        expect(Number.isFinite(obj.quaternion.w)).toBe(true);
      });
    };

    applyPreset('cruise');
    const cruiseHipY = torso.position.y;
    const cruiseHipZ = torso.position.z;
    const cruisePitch = torso.rotation.x;

    applyPreset('climb');
    expect(torso.rotation.x).toBeLessThan(cruisePitch);

    applyPreset('climb-stand');
    expect(torso.position.y).toBeGreaterThan(cruiseHipY + 0.02);

    applyPreset('sprint');
    expect(torso.rotation.x - cruisePitch).toBeGreaterThan(0.12);
    expect(torso.position.z - cruiseHipZ).toBeGreaterThan(0.18);

    applyPreset('tuck', Math.PI / 2);
    expect(torso.rotation.x - cruisePitch).toBeGreaterThan(0.08);

    applyPreset('offbike', 0.4);
    expect(bikeSway.position.x).toBeLessThan(-0.2);
    expect(torso.position.x).toBeGreaterThan(0.25);
    expect(shoeR.position.y).toBeLessThan(0.02);
    expect(shoeL.position.y).toBeLessThan(0.02);
    const headWorld = new THREE.Vector3();
    head.getWorldPosition(headWorld);
    expect(headWorld.y).toBeGreaterThan(1.38);

    rig.dispose();
  });

  it('disposes geometry, materials, and unshared textures while preserving shared cached textures', () => {
    const group = new THREE.Group();
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const ownedTex = new THREE.Texture();
    const sharedTex = new THREE.Texture();
    sharedTex.userData.shared = true;
    const mat = new THREE.MeshStandardMaterial({ map: ownedTex, normalMap: sharedTex });

    const geoSpy = vi.spyOn(geo, 'dispose');
    const matSpy = vi.spyOn(mat, 'dispose');
    const ownedTexSpy = vi.spyOn(ownedTex, 'dispose');
    const sharedTexSpy = vi.spyOn(sharedTex, 'dispose');

    group.add(new THREE.Mesh(geo, mat));
    group.add(new THREE.Mesh(geo, mat)); // duplicate ref should dispose once

    disposeObject3D(group);

    expect(geoSpy).toHaveBeenCalledTimes(1);
    expect(matSpy).toHaveBeenCalledTimes(1);
    expect(ownedTexSpy).toHaveBeenCalledTimes(1);
    expect(sharedTexSpy).not.toHaveBeenCalled();
  });

  it('uses 12 m road tiles and crossfades discrete spokes into radial motion blur at high RPM', () => {
    expect(ROAD_TILE_LENGTH_M).toBe(12);

    const rig = createCyclistRig3D({
      role: 'player',
      bike: BIKE_CATALOG[0],
      wheelset: WHEELSET_CATALOG[0],
      apparel: APPAREL_CATALOG[0],
    });
    const frontWheel = rig.root.getObjectByName('frontWheel')!;
    const wheelSpokes = frontWheel.getObjectByName('wheelSpokes')!;
    const blurDisc = frontWheel.getObjectByName('spokeBlurDisc') as THREE.Mesh;
    const spokeMesh = wheelSpokes.children[0] as THREE.Mesh;
    const spokeMat = spokeMesh.material as THREE.MeshStandardMaterial;
    const blurMat = blurDisc.material as THREE.MeshStandardMaterial;

    const dt = 0.05;
    let wheelAngle = 0;
    const stepAtRpm = (rpm: number, ticks: number) => {
      const omega = (rpm / 60) * Math.PI * 2;
      for (let i = 0; i < ticks; i++) {
        wheelAngle += omega * dt;
        rig.update(dt, {
          crankAngle: 0,
          wheelAngle,
          cadenceRpm: rpm > 0 ? 85 : 0,
          powerW: rpm > 0 ? 220 : 0,
          ftpW: 220,
          gradePct: 0,
          leanRad: 0,
          drafting: false,
          elapsedTime: i * dt,
        });
      }
    };

    // Slow climbing speed (100 RPM): crisp discrete spokes, no blur disc
    stepAtRpm(100, 10);
    expect(wheelSpokes.visible).toBe(true);
    expect(spokeMat.opacity).toBeCloseTo(1, 3);
    expect(blurDisc.visible).toBe(false);

    // High sprint/tuck speed (360 RPM): discrete spokes fade out, radial blur disc fades in
    stepAtRpm(360, 20);
    expect(wheelSpokes.visible).toBe(false);
    expect(blurDisc.visible).toBe(true);
    expect(blurMat.opacity).toBeGreaterThan(0.2);
    expect(blurMat.opacity).toBeLessThan(0.5);

    // Stationary: restores crisp spokes immediately
    stepAtRpm(0, 1);
    expect(wheelSpokes.visible).toBe(true);
    expect(spokeMat.opacity).toBeCloseTo(1, 3);
    expect(blurDisc.visible).toBe(false);

    rig.dispose();
  });

  it('renders Alpe 32mm Tan-Wall (shallow32) cleanly without revolutionMarkerDecal on either wheel', () => {
    const alpeWheels = WHEELSET_CATALOG.find((w) => w.id === 'climb-32-tan')!;
    const rig = createCyclistRig3D({
      role: 'player',
      bike: BIKE_CATALOG[0],
      wheelset: alpeWheels,
      apparel: APPAREL_CATALOG[0],
    });
    const front = rig.root.getObjectByName('frontWheel')!;
    const rear = rig.root.getObjectByName('rearWheel')!;
    expect(front.getObjectByName('revolutionMarkerDecal')).toBeUndefined();
    expect(rear.getObjectByName('revolutionMarkerDecal')).toBeUndefined();
    rig.dispose();
  });

  it('builds roadside delineators and polygon-offset road decals for every scenic theme', () => {
    expect(ROAD_TILE_LENGTH_M).toBe(12);
    expect(ROAD_PATTERN_TILES).toBe(4);

    // Lightweight 2D canvas stub for Node test environment (used by buildRoadSurfaceDecal)
    const noop = () => {};
    const fakeCtx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      fillRect: noop,
      strokeRect: noop,
      clearRect: noop,
      beginPath: noop,
      moveTo: noop,
      lineTo: noop,
      stroke: noop,
      fill: noop,
      save: noop,
      restore: noop,
      translate: noop,
    };
    const origDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => fakeCtx,
      }),
    };

    try {
      for (const theme of ['alpine', 'coastal', 'kyoto'] as const) {
        const delin = buildRoadsideDelineator(theme);
        expect(delin.children.length).toBe(2);
        disposeObject3D(delin);

        for (const variant of ['chevrons', 'patch', 'km-bar'] as const) {
          const decal = buildRoadSurfaceDecal(variant, theme);
          expect(decal).toBeInstanceOf(THREE.Mesh);
          const mat = decal.material as THREE.MeshStandardMaterial;
          expect(mat.polygonOffset).toBe(true);
          disposeObject3D(decal);
        }
      }
    } finally {
      if (origDoc === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        (globalThis as { document?: unknown }).document = origDoc;
      }
    }
  });

  it('builds diverse, deterministic regional flora for alpine, coastal, and kyoto worlds', () => {
    expect(EZ_TREE_SPECIES.length).toBe(9);
    for (const theme of ['alpine', 'coastal', 'kyoto'] as const) {
      const allowed = new Set<string>(REGIONAL_FLORA_SPECIES[theme]);
      const seen = new Set<string>();
      const ezCache = createEzTreeTemplateCache(theme);

      for (const side of ['left', 'right'] as const) {
        for (let seed = 0; seed < 36; seed++) {
          const prop = buildSceneryProp(theme, seed, side, ezCache);
          expect(prop).toBeInstanceOf(THREE.Group);
          expect(prop.children.length).toBeGreaterThan(0);
          expect(typeof prop.userData.species).toBe('string');
          expect(allowed.has(prop.userData.species as string)).toBe(true);
          expect(prop.userData.theme).toBe(theme);
          expect(typeof prop.userData.isLowFlora).toBe('boolean');
          seen.add(prop.userData.species as string);

          if (seed === 5) {
            const repeat = buildSceneryProp(theme, seed, side, ezCache);
            expect(repeat.userData.species).toBe(prop.userData.species);
            expect(repeat.children.length).toBe(prop.children.length);
            disposeObject3D(repeat);
          }

          disposeObject3D(prop);
        }
      }

      disposeEzTreeTemplateCache(ezCache);
      expect(seen.size).toBeGreaterThanOrEqual(5);
      expect(getRegionalGrassPalette(theme).length).toBeGreaterThanOrEqual(3);
      expect(getRegionalAccentPalette(theme).length).toBeGreaterThanOrEqual(3);

      const accentGeo = createVergeAccentGeometry(theme);
      const aPos = accentGeo.getAttribute('position');
      const aUv = accentGeo.getAttribute('uv');
      const aNorm = accentGeo.getAttribute('normal');
      const aCol = accentGeo.getAttribute('color');
      expect(aPos.count).toBeGreaterThan(0);
      expect(aUv.count).toBe(aPos.count);
      expect(aNorm.count).toBe(aPos.count);
      expect(aCol.count).toBe(aPos.count);
      let aNormYSum = 0;
      for (let i = 0; i < aNorm.count; i++) aNormYSum += aNorm.getY(i);
      expect(aNormYSum / aNorm.count).toBeGreaterThan(0.5);
      accentGeo.dispose();

      // Alpha-tested botanical DataTextures: 256×256 RGBA, shared, opaque + transparent pixels, non-black bleed prefill
      for (const tex of [getRegionalGrassTexture(theme), getRegionalAccentTexture(theme)]) {
        expect(tex).toBeInstanceOf(THREE.DataTexture);
        expect(tex.userData.shared).toBe(true);
        expect(tex.image.width).toBe(256);
        expect(tex.image.height).toBe(256);
        const raw = tex.image.data as Uint8Array;
        let opaqueCount = 0;
        let transparentCount = 0;
        let transparentRgbSum = 0;
        for (let p = 0; p < 256 * 256; p++) {
          const a = raw[p * 4 + 3];
          if (a > 128) opaqueCount++;
          if (a === 0) {
            transparentCount++;
            transparentRgbSum += raw[p * 4] + raw[p * 4 + 1] + raw[p * 4 + 2];
          }
        }
        expect(opaqueCount).toBeGreaterThan(1000);
        expect(transparentCount).toBeGreaterThan(1000);
        expect(transparentRgbSum / transparentCount).toBeGreaterThan(120);
      }
    }

    const grassGeo = createGrassClumpGeometry();
    const gPos = grassGeo.getAttribute('position');
    const gUv = grassGeo.getAttribute('uv');
    const gNorm = grassGeo.getAttribute('normal');
    const gCol = grassGeo.getAttribute('color');
    expect(gPos.count).toBeGreaterThan(0);
    expect(gUv.count).toBe(gPos.count);
    expect(gNorm.count).toBe(gPos.count);
    expect(gCol.count).toBe(gPos.count);
    let gNormYSum = 0;
    for (let i = 0; i < gPos.count; i++) {
      expect(Number.isFinite(gPos.getX(i))).toBe(true);
      expect(Number.isFinite(gPos.getY(i))).toBe(true);
      expect(Number.isFinite(gPos.getZ(i))).toBe(true);
      gNormYSum += gNorm.getY(i);
    }
    expect(gNormYSum / gNorm.count).toBeGreaterThan(0.5);
    grassGeo.dispose();
  });

  it('builds procedural FBM/ridged terrain heightfields, biome splats, horizon ridges, and coastal ocean', () => {
    for (const theme of ['alpine', 'coastal', 'kyoto'] as const) {
      expect(sampleTerrainOffsetY(10, 50, 0, 'left', theme)).toBeCloseTo(-0.04, 5);
      expect(sampleTerrainOffsetY(10, 50, 0, 'right', theme)).toBeCloseTo(-0.04, 5);

      const horizon = buildMountainHorizon(theme);
      expect(horizon).toBeInstanceOf(THREE.Mesh);
      const hPos = horizon.geometry.getAttribute('position');
      const hCol = horizon.geometry.getAttribute('color');
      expect(hPos.count).toBeGreaterThan(200);
      expect(hCol.count).toBe(hPos.count);
      disposeObject3D(horizon);
    }

    // Alpine rises into valley walls on both sides
    expect(sampleTerrainOffsetY(100, 120, 100, 'right', 'alpine')).toBeGreaterThan(10);
    expect(sampleTerrainOffsetY(-100, 120, 100, 'left', 'alpine')).toBeGreaterThan(10);

    // Coastal drops toward ocean on left and rises inland on right
    expect(sampleTerrainOffsetY(-100, 80, 100, 'left', 'coastal')).toBeLessThan(COASTAL_WATER_Y + 6);
    expect(sampleTerrainOffsetY(100, 80, 100, 'right', 'coastal')).toBeGreaterThan(10);

    // Biome splat colors differentiate meadow vs snow & flat vs steep cliff
    const meadow = new THREE.Color();
    const snow = new THREE.Color();
    const cliff = new THREE.Color();
    sampleTerrainColor(1.0, 0.08, 6, 10, 20, 'alpine', meadow);
    sampleTerrainColor(36.0, 0.25, 110, 10, 20, 'alpine', snow);
    sampleTerrainColor(8.0, 0.85, 30, 10, 20, 'alpine', cliff);
    expect(snow.r + snow.g + snow.b).toBeGreaterThan(meadow.r + meadow.g + meadow.b + 0.8);
    expect(cliff.equals(meadow)).toBe(false);

    const alpineDetail = createTerrainDetailTexture('alpine');
    const coastalDetail = createTerrainDetailTexture('coastal');
    const kyotoDetail = createTerrainDetailTexture('kyoto');

    for (const detail of [alpineDetail, coastalDetail, kyotoDetail]) {
      expect(detail.map.image.width).toBe(256);
      expect(detail.map.image.height).toBe(256);
      expect(detail.bumpMap.image.width).toBe(256);
      expect(detail.roughnessMap.image.width).toBe(256);
      expect(detail.map.wrapS).toBe(THREE.RepeatWrapping);
      expect(detail.bumpMap.wrapT).toBe(THREE.RepeatWrapping);
      expect(detail.roughnessMap.wrapS).toBe(THREE.RepeatWrapping);
      expect(detail.map.generateMipmaps).toBe(true);

      // Verify non-trivial randomized texture variance
      const bytes = detail.map.image.data as Uint8Array;
      let minR = 255;
      let maxR = 0;
      for (let i = 0; i < bytes.length; i += 64) {
        if (bytes[i] < minR) minR = bytes[i];
        if (bytes[i] > maxR) maxR = bytes[i];
      }
      expect(maxR - minR).toBeGreaterThan(25);
    }

    // Verify each theme produces distinct randomized texture buffers
    const aBytes = alpineDetail.map.image.data as Uint8Array;
    const cBytes = coastalDetail.map.image.data as Uint8Array;
    const kBytes = kyotoDetail.map.image.data as Uint8Array;
    let diffAC = 0;
    let diffAK = 0;
    for (let i = 0; i < 4000; i += 4) {
      diffAC += Math.abs(aBytes[i] - cBytes[i]);
      diffAK += Math.abs(aBytes[i] - kBytes[i]);
    }
    expect(diffAC).toBeGreaterThan(500);
    expect(diffAK).toBeGreaterThan(500);

    // Mountain horizon accepts optional detail textures & populates UVs
    const texturedHorizon = buildMountainHorizon('alpine', alpineDetail);
    expect(texturedHorizon.geometry.getAttribute('uv').count).toBe(
      texturedHorizon.geometry.getAttribute('position').count,
    );
    texturedHorizon.geometry.dispose();
    (texturedHorizon.material as THREE.MeshStandardMaterial).dispose();

    for (const detail of [alpineDetail, coastalDetail, kyotoDetail]) {
      detail.map.dispose();
      detail.bumpMap.dispose();
      detail.roughnessMap.dispose();
    }

    // Cached terrain detail textures return shared singletons across calls
    const cachedA1 = getTerrainDetailTexture('alpine');
    const cachedA2 = getTerrainDetailTexture('alpine');
    expect(cachedA1).toBe(cachedA2);
    expect(cachedA1.map.userData.shared).toBe(true);
    expect(cachedA1.bumpMap.userData.shared).toBe(true);
    expect(cachedA1.roughnessMap.userData.shared).toBe(true);

    const ocean = buildCoastalOceanMesh();
    expect(ocean.mesh).toBeInstanceOf(THREE.Mesh);
    expect(ocean.mesh.position.y).toBe(COASTAL_WATER_Y);
    ocean.update(1.5);
    disposeObject3D(ocean.mesh);
    const oceanMat = ocean.mesh.material as THREE.MeshStandardMaterial;
    oceanMat.normalMap?.dispose();
  });

  it('matches real-world Google Maps vegetation density profiles across all three worlds', () => {
    const alpCfg = getThemeFloraDensityConfig('alpine');
    const cstCfg = getThemeFloraDensityConfig('coastal');
    const kyoCfg = getThemeFloraDensityConfig('kyoto');

    expect(kyoCfg.propSlotM).toBeLessThan(alpCfg.propSlotM);
    expect(kyoCfg.propSlotM).toBeLessThan(cstCfg.propSlotM);
    expect(kyoCfg.propCount).toBeGreaterThan(alpCfg.propCount);
    expect(kyoCfg.bgCount).toBeGreaterThan(cstCfg.bgCount);

    // Alpine: dense in lower valley, treeless above treeline (0.88) while krummholz stays visible
    let alpLowTrees = 0;
    let alpHighTrees = 0;
    let alpHighLowFlora = 0;
    for (let s = 0; s < 120; s++) {
      if (
        evaluateRoadsideFloraVisibility({
          theme: 'alpine',
          worldDistM: s * 6.2,
          side: 'right',
          isLowFlora: false,
          species: 'norway-spruce',
          layer: 'foreground',
          elevNorm: 0.15,
          slot: s,
        })
      ) {
        alpLowTrees += 1;
      }
      if (
        evaluateRoadsideFloraVisibility({
          theme: 'alpine',
          worldDistM: s * 6.2,
          side: 'right',
          isLowFlora: false,
          species: 'norway-spruce',
          layer: 'foreground',
          elevNorm: 0.88,
          slot: s,
        })
      ) {
        alpHighTrees += 1;
      }
      if (
        evaluateRoadsideFloraVisibility({
          theme: 'alpine',
          worldDistM: s * 6.2,
          side: 'right',
          isLowFlora: true,
          species: 'granite-krummholz',
          layer: 'foreground',
          elevNorm: 0.88,
          slot: s,
        })
      ) {
        alpHighLowFlora += 1;
      }
    }
    expect(alpLowTrees / 120).toBeGreaterThanOrEqual(0.65);
    expect(alpHighTrees).toBe(0);
    expect(alpHighLowFlora).toBe(120);

    // Coastal: 0% background trees on ocean side; canyon pockets inland (~25-45%)
    let cstOceanBg = 0;
    let cstInlandTrees = 0;
    for (let s = 0; s < 200; s++) {
      if (
        evaluateRoadsideFloraVisibility({
          theme: 'coastal',
          worldDistM: s * 6.5,
          side: 'left',
          isLowFlora: false,
          species: 'monterey-cypress',
          layer: 'background',
          elevNorm: 0.3,
          slot: s,
        })
      ) {
        cstOceanBg += 1;
      }
      if (
        evaluateRoadsideFloraVisibility({
          theme: 'coastal',
          worldDistM: s * 6.5,
          side: 'right',
          isLowFlora: false,
          species: 'coast-live-oak',
          layer: 'foreground',
          elevNorm: 0.3,
          slot: s,
        })
      ) {
        cstInlandTrees += 1;
      }
    }
    expect(cstOceanBg).toBe(0);
    expect(cstInlandTrees / 200).toBeGreaterThan(0.2);
    expect(cstInlandTrees / 200).toBeLessThan(0.5);

    // Kyoto: closed-canopy wall (>= 90% foreground & background tall trees/bamboo)
    let kyoFg = 0;
    for (let s = 0; s < 120; s++) {
      if (
        evaluateRoadsideFloraVisibility({
          theme: 'kyoto',
          worldDistM: s * 4.4,
          side: 'left',
          isLowFlora: false,
          species: 'moso-bamboo',
          layer: 'foreground',
          elevNorm: 0.4,
          slot: s,
        })
      ) {
        kyoFg += 1;
      }
    }
    expect(kyoFg / 120).toBeGreaterThanOrEqual(0.9);
  });

  it('centers world slicing window around camera view and orders graphics quality presets', () => {
    const spanM = 264;
    const chaseStart = computeCameraWindowStartM(-4.55, 0.99, spanM);
    expect(chaseStart).toBeLessThan(-15);
    expect(chaseStart).toBeGreaterThan(-35);
    expect(chaseStart + spanM).toBeGreaterThan(200);

    // Side camera shows far behind the rider (no rear cutoff) while still covering ahead
    const sideStart = computeCameraWindowStartM(1.2, -0.22, spanM);
    expect(sideStart).toBeLessThan(-130);
    expect(sideStart + spanM).toBeGreaterThan(90);

    const droneStart = computeCameraWindowStartM(-9.5, 0.85, spanM);
    expect(droneStart).toBeLessThan(-35);

    // Subtle corner camera roll tilts camera.up in chase/pov and stays level in side/drone
    const rollCam = new THREE.PerspectiveCamera(58, 16 / 9, 0.2, 460);
    const chaseState = createCameraRigState();
    updateStageCamera(rollCam, chaseState, {
      cameraMode: 'chase',
      dt: 1,
      playerLaneX: 1.25,
      backWorldX: 0,
      backWorldY: 0,
      aheadWorldX: 0,
      aheadWorldY: 0,
      bankRollRad: -0.25,
    });
    expect(rollCam.up.x).toBeGreaterThan(0);

    const povState = createCameraRigState();
    updateStageCamera(rollCam, povState, {
      cameraMode: 'pov',
      dt: 1,
      playerLaneX: 1.25,
      backWorldX: 0,
      backWorldY: 0,
      aheadWorldX: 0,
      aheadWorldY: 0,
      bankRollRad: -0.25,
    });
    expect(rollCam.up.x).toBeGreaterThan(0);

    const sideState = createCameraRigState();
    updateStageCamera(rollCam, sideState, {
      cameraMode: 'side',
      dt: 1,
      playerLaneX: 1.25,
      backWorldX: 0,
      backWorldY: 0,
      aheadWorldX: 0,
      aheadWorldY: 0,
      bankRollRad: -0.25,
    });
    expect(rollCam.up.x).toBeCloseTo(0, 6);
    expect(rollCam.up.y).toBeCloseTo(1, 6);

    const droneState = createCameraRigState();
    updateStageCamera(rollCam, droneState, {
      cameraMode: 'drone',
      dt: 1,
      playerLaneX: 1.25,
      backWorldX: 0,
      backWorldY: 0,
      aheadWorldX: 0,
      aheadWorldY: 0,
      bankRollRad: -0.25,
    });
    expect(rollCam.up.x).toBeCloseTo(0, 6);
    expect(rollCam.up.y).toBeCloseTo(1, 6);

    // Main rider stays full sharpness & shadow resolution across every quality preset
    for (const q of ['eco', 'balanced', 'ultra'] as const) {
      expect(GRAPHICS_QUALITY_PRESETS[q].maxDpr).toBe(2.0);
      expect(GRAPHICS_QUALITY_PRESETS[q].antialias).toBe(true);
      expect(GRAPHICS_QUALITY_PRESETS[q].shadowMapSize).toBeGreaterThanOrEqual(1024);
    }

    // World scenery & other-rider density/cost scale cleanly across presets
    expect(GRAPHICS_QUALITY_PRESETS.eco.floraScale).toBeLessThan(
      GRAPHICS_QUALITY_PRESETS.balanced.floraScale,
    );
    expect(GRAPHICS_QUALITY_PRESETS.balanced.floraScale).toBeLessThan(
      GRAPHICS_QUALITY_PRESETS.ultra.floraScale,
    );
    expect(GRAPHICS_QUALITY_PRESETS.eco.ambientRiderCount).toBeLessThan(
      GRAPHICS_QUALITY_PRESETS.balanced.ambientRiderCount,
    );
    expect(GRAPHICS_QUALITY_PRESETS.balanced.ambientRiderCount).toBeLessThan(
      GRAPHICS_QUALITY_PRESETS.ultra.ambientRiderCount,
    );
    expect(GRAPHICS_QUALITY_PRESETS.eco.useEzTrees).toBe(false);
    expect(GRAPHICS_QUALITY_PRESETS.balanced.useEzTrees).toBe(true);
    expect(GRAPHICS_QUALITY_PRESETS.eco.terrainAntiTile).toBe(false);
    expect(GRAPHICS_QUALITY_PRESETS.balanced.terrainAntiTile).toBe(true);
    expect(GRAPHICS_QUALITY_PRESETS.ultra.otherRiderShadows).toBe(true);
    expect(GRAPHICS_QUALITY_PRESETS.eco.lodNearM).toBeLessThan(
      GRAPHICS_QUALITY_PRESETS.balanced.lodNearM,
    );
    expect(GRAPHICS_QUALITY_PRESETS.balanced.lodNearM).toBeLessThan(
      GRAPHICS_QUALITY_PRESETS.ultra.lodNearM,
    );
    expect(GRAPHICS_QUALITY_PRESETS.eco.grassFadeEndM).toBeLessThan(
      GRAPHICS_QUALITY_PRESETS.balanced.grassFadeEndM,
    );
    expect(GRAPHICS_QUALITY_PRESETS.balanced.grassFadeEndM).toBeLessThan(
      GRAPHICS_QUALITY_PRESETS.ultra.grassFadeEndM,
    );

    // Curated Distance LOD aggressiveness presets scale monotonically
    expect(LOD_DISTANCE_PRESETS.aggressive.lodNearM).toBeLessThan(
      LOD_DISTANCE_PRESETS.average.lodNearM,
    );
    expect(LOD_DISTANCE_PRESETS.average.lodNearM).toBeLessThan(
      LOD_DISTANCE_PRESETS.mild.lodNearM,
    );
    expect(LOD_DISTANCE_PRESETS.mild.lodNearM).toBeLessThan(
      LOD_DISTANCE_PRESETS.off.lodNearM,
    );
    expect(LOD_DISTANCE_PRESETS.aggressive.lodFarM).toBeLessThan(
      LOD_DISTANCE_PRESETS.average.lodFarM,
    );
    expect(LOD_DISTANCE_PRESETS.average.lodFarM).toBeLessThan(
      LOD_DISTANCE_PRESETS.mild.lodFarM,
    );
    expect(LOD_DISTANCE_PRESETS.mild.lodFarM).toBeLessThan(
      LOD_DISTANCE_PRESETS.off.lodFarM,
    );
    expect(LOD_DISTANCE_PRESETS.aggressive.grassFadeEndM).toBeLessThan(
      LOD_DISTANCE_PRESETS.average.grassFadeEndM,
    );
    expect(LOD_DISTANCE_PRESETS.average.grassFadeEndM).toBeLessThan(
      LOD_DISTANCE_PRESETS.mild.grassFadeEndM,
    );

    // Shadow softness presets cover all 4 modes with strictly increasing penumbra radius
    expect(SHADOW_SOFTNESS_PRESETS.off.enabled).toBe(false);
    expect(SHADOW_SOFTNESS_PRESETS.crisp.enabled).toBe(true);
    expect(SHADOW_SOFTNESS_PRESETS.soft.enabled).toBe(true);
    expect(SHADOW_SOFTNESS_PRESETS['ultra-soft'].enabled).toBe(true);
    expect(SHADOW_SOFTNESS_PRESETS.crisp.radius).toBeLessThan(
      SHADOW_SOFTNESS_PRESETS.soft.radius,
    );
    expect(SHADOW_SOFTNESS_PRESETS.soft.radius).toBeLessThan(
      SHADOW_SOFTNESS_PRESETS['ultra-soft'].radius,
    );
    expect(SHADOW_SOFTNESS_PRESETS.soft.intensity).toBeLessThan(
      SHADOW_SOFTNESS_PRESETS.crisp.intensity,
    );

    // Dual-layer crisp main-rider shadow isolation & idempotent shader chaining
    expect(RIDER_SHADOW_LAYER).toBeGreaterThanOrEqual(1);
    expect(WORLD_SHADOW_LAYER).toBeGreaterThanOrEqual(1);
    expect(RIDER_SHADOW_LAYER).not.toBe(WORLD_SHADOW_LAYER);

    const testMat = new THREE.MeshStandardMaterial();
    let prevCompiled = false;
    testMat.customProgramCacheKey = () => 'existing-key';
    testMat.onBeforeCompile = () => {
      prevCompiled = true;
    };
    applyDualCrispRiderShadowShader(testMat);
    const cacheKey = testMat.customProgramCacheKey();
    expect(cacheKey).toContain('existing-key');
    expect(cacheKey).toContain('vv-dual-crisp-rider-shadow-v2');
    const mockShader = {
      fragmentShader: 'void main() { #include <lights_fragment_begin> }',
      vertexShader: '',
      uniforms: {},
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    testMat.onBeforeCompile(mockShader, {} as THREE.WebGLRenderer);
    expect(prevCompiled).toBe(true);
    expect(mockShader.fragmentShader).toContain('directionalShadowMap[ 1 ]');
    expect(mockShader.fragmentShader).toContain('min( vvWorldShadow, vvRiderShadow )');

    // Calling twice must be idempotent (no duplicate key suffix)
    applyDualCrispRiderShadowShader(testMat);
    expect(testMat.customProgramCacheKey()).toBe(cacheKey);
    testMat.dispose();
    expect(LOD_DISTANCE_PRESETS.mild.grassFadeEndM).toBeLessThan(
      LOD_DISTANCE_PRESETS.off.grassFadeEndM,
    );
    expect(LOD_DISTANCE_PRESETS.off.terrainShaderLod).toBe(false);
    expect(LOD_DISTANCE_PRESETS.off.riderIkLod).toBe(false);
    expect(LOD_DISTANCE_PRESETS.average.terrainShaderLod).toBe(true);
  });

  it('wraps flora in 3-tier camera-distance THREE.LOD and protects shared far proxy assets on dispose', () => {
    const highDetail = buildSceneryProp('alpine', 2, 'right');
    const midFallback = buildSceneryProp('alpine', 2, 'right');
    // Force a tall tree species for 3-tier verification
    highDetail.userData.isLowFlora = false;
    highDetail.userData.species = 'norway-spruce';

    const countTris = (obj: THREE.Object3D): number => {
      let tris = 0;
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          const geo = child.geometry;
          tris += geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;
        }
      });
      return tris;
    };

    const lod = wrapPropWithLod(highDetail, {
      nearDistM: 50,
      farDistM: 120,
      midFallback,
    });
    expect(lod).toBeInstanceOf(THREE.LOD);
    expect(lod.levels).toHaveLength(3);
    expect(lod.levels[0].distance).toBe(0);
    expect(lod.levels[1].distance).toBe(50);
    expect(lod.levels[2].distance).toBe(120);
    expect(lod.userData.species).toBe('norway-spruce');
    expect(lod.userData.theme).toBe('alpine');

    const farProxy = lod.levels[2].object;
    const highTris = countTris(highDetail);
    const farTris = countTris(farProxy);
    expect(farTris).toBeGreaterThan(0);
    expect(farTris).toBeLessThan(highTris * 0.25);

    const sharedGeos: THREE.BufferGeometry[] = [];
    farProxy.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        expect(child.castShadow).toBe(false);
        expect(child.receiveShadow).toBe(false);
        expect(child.geometry.userData.shared).toBe(true);
        sharedGeos.push(child.geometry);
      }
    });
    expect(sharedGeos.length).toBeGreaterThan(0);

    // Distance switching via THREE.LOD.update(camera)
    const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.2, 460);
    lod.updateMatrixWorld(true);

    cam.position.set(0, 2, 15);
    cam.updateMatrixWorld(true);
    lod.update(cam);
    expect(lod.levels[0].object.visible).toBe(true);
    expect(lod.levels[1].object.visible).toBe(false);
    expect(lod.levels[2].object.visible).toBe(false);

    cam.position.set(0, 2, 80);
    cam.updateMatrixWorld(true);
    lod.update(cam);
    expect(lod.levels[0].object.visible).toBe(false);
    expect(lod.levels[1].object.visible).toBe(true);
    expect(lod.levels[2].object.visible).toBe(false);

    cam.position.set(0, 2, 150);
    cam.updateMatrixWorld(true);
    lod.update(cam);
    expect(lod.levels[0].object.visible).toBe(false);
    expect(lod.levels[1].object.visible).toBe(false);
    expect(lod.levels[2].object.visible).toBe(true);

    // Shared proxy geometries must NOT be disposed when the LOD is disposed
    const disposeSpy = vi.spyOn(sharedGeos[0], 'dispose');
    disposeObject3D(lod);
    expect(disposeSpy).not.toHaveBeenCalled();
    disposeSpy.mockRestore();

    // Tall tree LOD 0 includes a soft baked ground contact shadow
    let foundContactShadow = false;
    highDetail.traverse((child) => {
      if (child.userData?.isContactShadow) foundContactShadow = true;
    });
    expect(foundContactShadow).toBe(true);
  });

  it('orders 3-tier flora LODs monotonically by planar view depth and scales terrain shader LOD thresholds', () => {
    const nearDistM = 62;
    const farDistM = 122;

    // 1. Non-ez-tree tall props without midFallback still synthesize 3-tier shared proxies
    const makeTallProp = (species: string, heightM: number) => {
      const g = new THREE.Group();
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, heightM, 2.4),
        new THREE.MeshBasicMaterial({ color: 0x336633 }),
      );
      mesh.position.y = heightM * 0.5;
      g.add(mesh);
      g.userData = { species, theme: 'kyoto', isLowFlora: false };
      return g;
    };

    for (const species of ['moso-bamboo', 'coastal-fan-palm', 'temple-lantern-torii']) {
      const lod = wrapPropWithLod(makeTallProp(species, 7.5), { nearDistM, farDistM });
      expect(lod.levels).toHaveLength(3);
      expect(lod.levels[0].distance).toBe(0);
      expect(lod.levels[1].distance).toBe(nearDistM);
      expect(lod.levels[2].distance).toBe(farDistM);

      const spies: Array<ReturnType<typeof vi.spyOn>> = [];
      for (const lvlIdx of [1, 2]) {
        let meshCount = 0;
        lod.levels[lvlIdx].object.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            meshCount += 1;
            expect(child.castShadow).toBe(false);
            expect(child.receiveShadow).toBe(false);
            expect(child.geometry.userData.shared).toBe(true);
            const mat = child.material as THREE.Material;
            expect(mat.userData.shared).toBe(true);
            spies.push(vi.spyOn(child.geometry, 'dispose'));
            spies.push(vi.spyOn(mat, 'dispose'));
          }
        });
        expect(meshCount).toBeGreaterThan(0);
      }

      disposeObject3D(lod);
      for (const spy of spies) {
        expect(spy).not.toHaveBeenCalled();
        spy.mockRestore();
      }
    }

    // 2. Planar view-depth ordering: elevated hillside spruce closer in Z stays full detail
    //    while farther road-edge bamboo drops to mid detail and far tree drops to far detail.
    const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.2, 460);
    cam.position.set(1.25, 2.25, -4.55);
    cam.lookAt(0.81, 1.15, 10);
    cam.updateMatrixWorld(true);

    const hillsideSpruce = wrapPropWithLod(makeTallProp('norway-spruce', 9), {
      nearDistM,
      farDistM,
    });
    hillsideSpruce.position.set(-24, 22, 48);
    hillsideSpruce.updateMatrixWorld(true);
    hillsideSpruce.update(cam);

    const roadBamboo = wrapPropWithLod(makeTallProp('moso-bamboo', 9), {
      nearDistM,
      farDistM,
    });
    roadBamboo.position.set(6, 0, 60);
    roadBamboo.updateMatrixWorld(true);
    roadBamboo.update(cam);

    const farTree = wrapPropWithLod(makeTallProp('norway-spruce', 9), {
      nearDistM,
      farDistM,
    });
    farTree.position.set(5, 0, 125);
    farTree.updateMatrixWorld(true);
    farTree.update(cam);

    expect(hillsideSpruce.getCurrentLevel()).toBe(0);
    expect(roadBamboo.getCurrentLevel()).toBe(1);
    expect(farTree.getCurrentLevel()).toBe(2);

    // Monotonic non-decreasing LOD level across a corridor grid of varying (x, y, z)
    // ordered by true camera forward view-depth (accounts for chase camera pitch/yaw tilt).
    const testLod = wrapPropWithLod(makeTallProp('norway-spruce', 8), { nearDistM, farDistM });
    const camForward = new THREE.Vector3();
    cam.getWorldDirection(camForward);
    const zSamples = [15, 35, 48, 56, 62, 75, 105, 118, 128, 150];
    const gridSamples: Array<{ fwd: number; lvl: number }> = [];
    for (const z of zSamples) {
      for (const [x, y] of [
        [-24, 20],
        [-10, 4],
        [6, 0],
        [18, -5],
      ]) {
        testLod.position.set(x, y, z);
        testLod.updateMatrixWorld(true);
        testLod.update(cam);
        const fwd = testLod.position.clone().sub(cam.position).dot(camForward);
        gridSamples.push({ fwd, lvl: testLod.getCurrentLevel() });
      }
    }
    gridSamples.sort((a, b) => a.fwd - b.fwd);
    for (let i = 1; i < gridSamples.length; i++) {
      expect(gridSamples[i].lvl).toBeGreaterThanOrEqual(gridSamples[i - 1].lvl);
    }
    expect(gridSamples[0].lvl).toBe(0);
    expect(gridSamples[gridSamples.length - 1].lvl).toBe(2);

    // 3. Off-screen props in a sideways-looking camera still downgrade to mid/far LOD
    cam.position.set(5.6, 1.75, 1.2);
    cam.lookAt(1.25, 0.95, 0.2);
    cam.updateMatrixWorld(true);
    testLod.position.set(1.25, 0, 140);
    testLod.updateMatrixWorld(true);
    testLod.update(cam);
    expect(testLod.getCurrentLevel()).toBe(1);
    testLod.position.set(1.25, 0, 170);
    testLod.updateMatrixWorld(true);
    testLod.update(cam);
    expect(testLod.getCurrentLevel()).toBe(2);

    disposeObject3D(hillsideSpruce);
    disposeObject3D(roadBamboo);
    disposeObject3D(farTree);
    disposeObject3D(testLod);

    // 4. Terrain anti-tiling shader scales thresholds with lodNearM / lodFarM
    const terrainMat = new THREE.MeshStandardMaterial();
    applyTerrainAntiTilingShader(terrainMat, true, 36, 78);
    expect(terrainMat.customProgramCacheKey()).toContain('36.0-78.0');
    const mockShader = {
      fragmentShader: `
        #include <map_fragment>
        #include <roughnessmap_fragment>
        #include <bumpmap_pars_fragment>
      `,
      vertexShader: '',
      uniforms: {},
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    terrainMat.onBeforeCompile(mockShader, {} as THREE.WebGLRenderer);
    expect(mockShader.fragmentShader).toContain('smoothstep( 36.0, 78.0, tvDist )');
    expect(mockShader.fragmentShader).toContain('smoothstep( 26.0, 68.0, tvDistB )');
    terrainMat.dispose();
  });

  it('builds additive volumetric sun rigs and shared baked ground contact shadows', () => {
    for (const theme of ['alpine', 'coastal', 'kyoto'] as const) {
      const rig = buildVolumetricSunRig(theme);
      expect(rig.sunDirection.length()).toBeCloseTo(1, 5);
      let spriteCount = 0;
      let rayMeshCount = 0;
      rig.root.traverse((obj) => {
        if (obj instanceof THREE.Sprite) {
          spriteCount += 1;
          expect(obj.material.blending).toBe(THREE.AdditiveBlending);
          expect(obj.material.depthWrite).toBe(false);
        } else if (obj instanceof THREE.Mesh) {
          rayMeshCount += 1;
          const mat = obj.material as THREE.MeshBasicMaterial;
          expect(mat.blending).toBe(THREE.AdditiveBlending);
          expect(mat.depthWrite).toBe(false);
        }
      });
      expect(spriteCount).toBe(2);
      expect(rayMeshCount).toBeGreaterThanOrEqual(10);
      rig.update(1.5);
      disposeObject3D(rig.root);
    }

    const shadow = createGroundContactShadow(1.25, 2.35, 0.56);
    expect(shadow.castShadow).toBe(false);
    expect(shadow.receiveShadow).toBe(false);
    expect(shadow.geometry.userData.shared).toBe(true);
    const sMat = shadow.material as THREE.MeshBasicMaterial;
    expect(sMat.depthWrite).toBe(false);
    expect(sMat.userData.shared).toBe(true);
    expect(sMat.map?.userData.shared).toBe(true);
  });

  it('builds physical cloth materials, 256×256 procedural fabric PBR maps, metric UVs, and outward-biased creases', async () => {
    const createdCanvases: Array<{
      width: number;
      height: number;
      lastImg?: { width: number; height: number; data: Uint8ClampedArray };
    }> = [];
    const origDocument = (globalThis as { document?: unknown }).document;
    vi.resetModules();

    try {
      (globalThis as { document?: unknown }).document = {
        createElement: () => {
          const entry: {
            width: number;
            height: number;
            lastImg?: { width: number; height: number; data: Uint8ClampedArray };
            getContext: () => unknown;
          } = {
            width: 0,
            height: 0,
            getContext: () => ({
              createImageData: (w: number, h: number) => ({
                width: w,
                height: h,
                data: new Uint8ClampedArray(w * h * 4),
              }),
              putImageData: (img: { width: number; height: number; data: Uint8ClampedArray }) => {
                entry.lastImg = img;
              },
              fillStyle: '',
              strokeStyle: '',
              lineWidth: 1,
              font: '',
              textAlign: '',
              textBaseline: '',
              fillRect: () => {},
              strokeRect: () => {},
              fillText: () => {},
              createLinearGradient: () => ({ addColorStop: () => {} }),
              createRadialGradient: () => ({ addColorStop: () => {} }),
              beginPath: () => {},
              arc: () => {},
              ellipse: () => {},
              quadraticCurveTo: () => {},
              bezierCurveTo: () => {},
              clearRect: () => {},
              roundRect: () => {},
              fill: () => {},
              stroke: () => {},
              moveTo: () => {},
              lineTo: () => {},
              closePath: () => {},
              save: () => {},
              restore: () => {},
              translate: () => {},
              rotate: () => {},
              scale: () => {},
              setLineDash: () => {},
            }),
          };
          createdCanvases.push(entry);
          return entry;
        },
      };

      const { getPbrMicroMaps: loadMicroMaps } = await import(
        '../engine3d/textures/pbrMicroTextures'
      );

      for (const [kind, expectedSize] of [
        ['lycra', 256],
        ['bibs', 256],
        ['ribbedSock', 256],
        ['carbon', 128],
        ['skin', 128],
      ] as const) {
        const maps = loadMicroMaps(kind);
        expect(maps, `Expected PBR maps for ${kind}`).toBeDefined();
        expect(maps!.normalMap.image.width).toBe(expectedSize);
        expect(maps!.normalMap.image.height).toBe(expectedSize);
        expect(maps!.roughnessMap.image.width).toBe(expectedSize);
        expect(maps!.roughnessMap.image.height).toBe(expectedSize);
        expect(maps!.normalMap.userData.shared).toBe(true);
        expect(maps!.roughnessMap.userData.shared).toBe(true);
        expect(maps!.normalMap.wrapS).toBe(THREE.RepeatWrapping);
        expect(maps!.normalMap.wrapT).toBe(THREE.RepeatWrapping);
        expect(maps!.normalMap.colorSpace).toBe(THREE.NoColorSpace);
        expect(maps!.roughnessMap.colorSpace).toBe(THREE.NoColorSpace);

        // Confirm real height/normal & roughness contrast (not flat)
        const nData = (
          maps!.normalMap.image as unknown as { lastImg: { data: Uint8ClampedArray } }
        ).lastImg.data;
        const rData = (
          maps!.roughnessMap.image as unknown as { lastImg: { data: Uint8ClampedArray } }
        ).lastImg.data;
        let minNx = 255;
        let maxNx = 0;
        let minR = 255;
        let maxR = 0;
        for (let p = 0; p < nData.length; p += 16) {
          if (nData[p] < minNx) minNx = nData[p];
          if (nData[p] > maxNx) maxNx = nData[p];
          if (rData[p] < minR) minR = rData[p];
          if (rData[p] > maxR) maxR = rData[p];
        }
        expect(maxNx - minNx, `${kind} normal variation`).toBeGreaterThan(20);
        expect(maxR - minR, `${kind} roughness variation`).toBeGreaterThan(10);
      }
      expect(createdCanvases.length).toBeGreaterThanOrEqual(10);

      // Build player rig with fresh module context so materials pick up the mock PBR maps
      const { createCyclistRig3D: createRigFresh } = await import(
        '../engine3d/cyclist/createCyclistRig3D'
      );
      const { resolveLoadout: resolveFresh } = await import('../data/garageCatalog');
      const loadout = resolveFresh({
        bikeId: 'velo-aero-rs',
        wheelsetId: 'aero-4556-pro',
        apparelId: 'kyoto-blossom',
      });
      const playerRig = createRigFresh({
        role: 'player',
        ...loadout,
        apparel: { ...loadout.apparel, rainbowBands: true },
      });
      const holoRig = createRigFresh({ role: 'ghost', ghostStyle: 'holoreplay' });
      const roboRig = createRigFresh({ role: 'ghost', ghostStyle: 'robopacer' });

      const lycraMaps = loadMicroMaps('lycra')!;
      const bibMaps = loadMicroMaps('bibs')!;
      const sockMaps = loadMicroMaps('ribbedSock')!;

      const clothExpectations: Array<[string, typeof lycraMaps, number, number]> = [
        ['jerseyShell', lycraMaps, 0.55, 0.75],
        ['jerseyCollar', lycraMaps, 0.55, 0.75],
        ['bibShortsShell', bibMaps, 0.55, 0.75],
        ['sockRight', sockMaps, 0.4, 0.5],
        ['sockAnkleRight', sockMaps, 0.4, 0.5],
        ['sockBridgeRight', sockMaps, 0.4, 0.5],
      ];

      for (const [meshName, expectedMaps, minNs, maxNs] of clothExpectations) {
        const mesh = playerRig.root.getObjectByName(meshName) as THREE.Mesh;
        expect(mesh, `Missing ${meshName}`).toBeInstanceOf(THREE.Mesh);
        const mat = mesh.material as THREE.MeshPhysicalMaterial;
        expect(mat, `${meshName} should be MeshPhysicalMaterial`).toBeInstanceOf(
          THREE.MeshPhysicalMaterial,
        );
        expect(mat.sheen).toBeGreaterThanOrEqual(0.3);
        expect(mat.sheen).toBeLessThanOrEqual(0.42);
        expect(mat.sheenRoughness).toBeGreaterThanOrEqual(0.72);
        expect(mat.sheenRoughness).toBeLessThanOrEqual(0.82);
        expect(mat.normalMap).toBe(expectedMaps.normalMap);
        expect(mat.roughnessMap).toBe(expectedMaps.roughnessMap);
        expect(mat.normalScale.x).toBeGreaterThanOrEqual(minNs);
        expect(mat.normalScale.x).toBeLessThanOrEqual(maxNs);

        // Verify valid metric UVs (non-collapsed, spanning >= 0.4 tiles)
        const uv = mesh.geometry.attributes.uv as THREE.BufferAttribute;
        expect(uv, `${meshName} missing UVs`).toBeDefined();
        let minU = Infinity;
        let maxU = -Infinity;
        let minV = Infinity;
        let maxV = -Infinity;
        for (let i = 0; i < uv.count; i++) {
          const u = uv.getX(i);
          const v = uv.getY(i);
          if (u < minU) minU = u;
          if (u > maxU) maxU = u;
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
        expect(maxU - minU, `${meshName} UV U span`).toBeGreaterThan(0.4);
        expect(maxV - minV, `${meshName} UV V span`).toBeGreaterThan(0.4);
      }

      // Rear dossard decal must retain its exact [0, 1] UV mapping
      const dossard = playerRig.root.getObjectByName('raceDossard') as THREE.SkinnedMesh;
      expect(dossard).toBeInstanceOf(THREE.SkinnedMesh);
      const dUv = dossard.geometry.attributes.uv as THREE.BufferAttribute;
      let dMinU = Infinity;
      let dMaxU = -Infinity;
      let dMinV = Infinity;
      let dMaxV = -Infinity;
      for (let i = 0; i < dUv.count; i++) {
        dMinU = Math.min(dMinU, dUv.getX(i));
        dMaxU = Math.max(dMaxU, dUv.getX(i));
        dMinV = Math.min(dMinV, dUv.getY(i));
        dMaxV = Math.max(dMaxV, dUv.getY(i));
      }
      expect(dMinU).toBeCloseTo(0, 4);
      expect(dMaxU).toBeCloseTo(1, 4);
      expect(dMinV).toBeCloseTo(0, 4);
      expect(dMaxV).toBeCloseTo(1, 4);

      // Ghosts stay unchanged (holo = ShaderMaterial, robo = MeshStandardMaterial non-physical)
      const holoJersey = holoRig.root.getObjectByName('jerseyShell') as THREE.Mesh;
      expect(holoJersey.material).toBeInstanceOf(THREE.ShaderMaterial);
      const roboJersey = roboRig.root.getObjectByName('jerseyShell') as THREE.Mesh;
      expect(roboJersey.material).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(roboJersey.material).not.toBeInstanceOf(THREE.MeshPhysicalMaterial);

      // Verify outward-biased jersey & bib crease AO variation & sock top-cuff band relief
      const jerseyMesh = playerRig.root.getObjectByName('jerseyShell') as THREE.SkinnedMesh;
      const jCol = jerseyMesh.geometry.attributes.color as THREE.BufferAttribute;
      let jLumaMin = Infinity;
      let jLumaMax = -Infinity;
      for (let i = 0; i < jCol.count; i++) {
        const l = 0.2126 * jCol.getX(i) + 0.7152 * jCol.getY(i) + 0.0722 * jCol.getZ(i);
        if (l < jLumaMin) jLumaMin = l;
        if (l > jLumaMax) jLumaMax = l;
      }
      expect(jLumaMax - jLumaMin).toBeGreaterThan(0.05);

      const bibMesh = playerRig.root.getObjectByName('bibShortsShell') as THREE.SkinnedMesh;
      const bCol = bibMesh.geometry.attributes.color as THREE.BufferAttribute;
      let bLumaMin = Infinity;
      let bLumaMax = -Infinity;
      for (let i = 0; i < bCol.count; i++) {
        const l = 0.2126 * bCol.getX(i) + 0.7152 * bCol.getY(i) + 0.0722 * bCol.getZ(i);
        if (l < bLumaMin) bLumaMin = l;
        if (l > bLumaMax) bLumaMax = l;
      }
      expect(bLumaMax - bLumaMin).toBeGreaterThan(0.01);

      const sockMesh = playerRig.root.getObjectByName('sockRight') as THREE.Mesh;
      const sPos = sockMesh.geometry.attributes.position as THREE.BufferAttribute;
      let topBandMaxR = 0;
      let belowBandMaxR = 0;
      for (let i = 0; i < sPos.count; i++) {
        const y = sPos.getY(i);
        const r = Math.hypot(sPos.getX(i), sPos.getZ(i));
        if (y >= 0.04 && y <= 0.088) topBandMaxR = Math.max(topBandMaxR, r);
        if (y >= 0.1 && y <= 0.14) belowBandMaxR = Math.max(belowBandMaxR, r);
      }
      expect(topBandMaxR).toBeGreaterThan(belowBandMaxR);

      playerRig.dispose();
      holoRig.dispose();
      roboRig.dispose();
    } finally {
      vi.resetModules();
      if (origDocument === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        (globalThis as { document?: unknown }).document = origDocument;
      }
    }
  });

  it('builds a dedicated female rider rig with ponytail and hair tie while omitting them on male riders', () => {
    const maleRig = createCyclistRig3D({ role: 'player', gender: 'male' });
    const femaleRig = createCyclistRig3D({ role: 'player', gender: 'female' });

    expect(maleRig.headAnchor.getObjectByName('riderPonytail')).toBeUndefined();
    expect(maleRig.headAnchor.getObjectByName('riderHairTie')).toBeUndefined();

    const ponytail = femaleRig.headAnchor.getObjectByName('riderPonytail') as THREE.Mesh | undefined;
    const hairTie = femaleRig.headAnchor.getObjectByName('riderHairTie') as THREE.Mesh | undefined;
    expect(ponytail).toBeInstanceOf(THREE.Mesh);
    expect(hairTie).toBeInstanceOf(THREE.Mesh);

    const pos = ponytail!.geometry.attributes.position;
    for (let i = 0; i < pos.array.length; i++) {
      expect(Number.isFinite(pos.array[i])).toBe(true);
    }

    femaleRig.update(0.016, {
      crankAngle: 0.7,
      wheelAngle: 1.5,
      cadenceRpm: 88,
      powerW: 190,
      ftpW: 200,
      gradePct: 2,
      leanRad: 0.04,
      drafting: false,
      elapsedTime: 0.5,
    });
    femaleRig.root.traverse((obj) => {
      expect(Number.isFinite(obj.position.x)).toBe(true);
      expect(Number.isFinite(obj.position.y)).toBe(true);
      expect(Number.isFinite(obj.position.z)).toBe(true);
    });

    maleRig.dispose();
    femaleRig.dispose();
  });
});
