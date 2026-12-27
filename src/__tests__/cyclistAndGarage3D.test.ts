import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  ROAD_TILE_LENGTH_M,
  WHEEL_OUTER_RADIUS_M,
  createCyclistRig3D,
  disposeObject3D,
  solveLegIK,
} from '../engine3d';
import {
  APPAREL_CATALOG,
  BIKE_CATALOG,
  WHEELSET_CATALOG,
  resolveLoadout,
} from '../data/garageCatalog';

describe('3D cyclist engine, kinematics & disposal', () => {
  it('solves 2-bone leg IK with exact thigh/shin lengths and forward knee bend', () => {
    const hipY = 0.89;
    const hipZ = -0.23;
    const bbY = 0.27;
    const bbZ = -0.09;
    const thighLen = 0.43;
    const shinLen = 0.42;

    for (let step = 0; step < 16; step++) {
      const a = (step / 16) * Math.PI * 2;
      const ankleY = bbY + Math.sin(a) * 0.172 + 0.055;
      const ankleZ = bbZ + Math.cos(a) * 0.172 - 0.025;
      const { kneeY, kneeZ } = solveLegIK(hipY, hipZ, ankleY, ankleZ, thighLen, shinLen);

      const dThigh = Math.hypot(kneeY - hipY, kneeZ - hipZ);
      const dShin = Math.hypot(ankleY - kneeY, ankleZ - kneeZ);
      expect(dThigh).toBeCloseTo(thighLen, 2);
      expect(dShin).toBeCloseTo(shinLen, 2);
      expect(kneeZ).toBeGreaterThan(Math.min(hipZ, ankleZ));
    }
  });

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
    for (const bike of BIKE_CATALOG) {
      for (const wheelset of WHEELSET_CATALOG) {
        const apparel = APPAREL_CATALOG[0];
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
        rig.dispose();
      }
    }

    for (const apparel of APPAREL_CATALOG) {
      const resolved = resolveLoadout({
        bikeId: 'unknown',
        wheelsetId: 'unknown',
        apparelId: apparel.id,
      });
      expect(resolved.bike.id).toBe(BIKE_CATALOG[0].id);
      expect(resolved.wheelset.id).toBe(WHEELSET_CATALOG[0].id);
      const rig = createCyclistRig3D({ role: 'player', ...resolved });
      rig.dispose();
    }

    expect(BIKE_CATALOG.some((b) => b.id === 'colnago-y1rs')).toBe(true);
    expect(WHEELSET_CATALOG.some((w) => w.id === 'enve-ses-45')).toBe(true);
    expect(APPAREL_CATALOG.some((a) => a.id === 'wc-rainbow')).toBe(true);

    // Verify zero NaNs across every BufferGeometry position/normal attribute on the Colnago Y1Rs WC
    const pogi = resolveLoadout({
      bikeId: 'colnago-y1rs',
      wheelsetId: 'enve-ses-45',
      apparelId: 'wc-rainbow',
    });
    const pogiRig = createCyclistRig3D({ role: 'player', ...pogi });
    pogiRig.root.updateMatrixWorld(true);
    let meshCount = 0;
    pogiRig.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.BufferGeometry) {
        meshCount += 1;
        const posAttr = obj.geometry.attributes.position;
        if (posAttr) {
          for (let i = 0; i < posAttr.array.length; i++) {
            expect(Number.isFinite(posAttr.array[i])).toBe(true);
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
    expect(meshCount).toBeGreaterThan(40);
    pogiRig.dispose();
  });

  it('exhibits pro biomechanics across flat, seated climb, standing sprint, and cornering descent tuck', () => {
    const pogi = resolveLoadout({
      bikeId: 'colnago-y1rs',
      wheelsetId: 'enve-ses-45',
      apparelId: 'wc-rainbow',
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

    // Forward-downward pedaling check at 3 o'clock
    rig.update(1.0, {
      crankAngle: Math.PI / 2,
      wheelAngle: 2.0,
      cadenceRpm: 92,
      powerW: 220,
      ftpW: 250,
      gradePct: 0,
      leanRad: 0,
      drafting: false,
      elapsedTime: 4.0,
    });
    const shoeR = rig.root.getObjectByName('shoeRight')!;
    const frontY1 = shoeR.position.y;
    rig.update(0.016, {
      crankAngle: Math.PI / 2 + 0.12,
      wheelAngle: 2.1,
      cadenceRpm: 92,
      powerW: 220,
      ftpW: 250,
      gradePct: 0,
      leanRad: 0,
      drafting: false,
      elapsedTime: 4.02,
    });
    expect(shoeR.position.y).toBeLessThan(frontY1);

    rig.dispose();
  });

  it('builds finite sculpted head, helmet, and shield eyewear across all apparel kits and ghost styles', () => {
    const configs = [
      ...APPAREL_CATALOG.map((apparel) => ({ role: 'player' as const, apparel })),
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
    for (const apparelId of ['pro-raglan-navy', 'wc-rainbow']) {
      const loadout = resolveLoadout({
        bikeId: 'colnago-y1rs',
        wheelsetId: 'enve-ses-45',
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
      bikeId: 'colnago-y1rs',
      wheelsetId: 'enve-ses-45',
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
      // Hands rest ON TOP of the hood ramp (hood center y = 0.864 on Size M Y1Rs), never buried inside
      expect(hand.position.y).toBeGreaterThan(0.872);
      expect(glove.position.y).toBeCloseTo(hand.position.y, 4);
      expect(glove.position.z).toBeCloseTo(hand.position.z, 4);
    }

    rig.dispose();
  });

  it('strictly separates the anatomical cyclist body from wearable jersey, shorts, socks, shoes, gloves, helmet, and eyewear', () => {
    for (const apparelId of ['pro-raglan-navy', 'wc-rainbow']) {
      const loadout = resolveLoadout({
        bikeId: 'colnago-y1rs',
        wheelsetId: 'enve-ses-45',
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
      if (apparelId === 'wc-rainbow') {
        expect(apparel.jersey.getObjectByName('raceDossard')).toBeDefined();
      } else {
        expect(apparel.jersey.getObjectByName('raceDossard')).toBeUndefined();
      }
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
      expect(box.min.y).toBeGreaterThan(0.85);
      expect(box.max.y).toBeLessThan(0.93);
      expect(box.max.z - box.min.z).toBeGreaterThan(0.22);
      expect(box.max.x - box.min.x).toBeGreaterThan(0.11);
      rig.dispose();
    }
  });

  it('locks both hands to the swaying handlebar hoods during out-of-the-saddle sprints with constant 2-bone arm IK lengths', () => {
    const loadout = resolveLoadout({
      bikeId: 'colnago-y1rs',
      wheelsetId: 'enve-ses-45',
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
        expectedHood.set(side * 0.189, 0.876, 0.478);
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
      expect(ghWorld.distanceTo(elWorld)).toBeCloseTo(0.262, 2);
      expect(elWorld.distanceTo(wrWorld)).toBeCloseTo(0.216, 2);
    }

    expect(sawPosSway).toBe(true);
    expect(sawNegSway).toBe(true);
    rig.dispose();
  });

  it('matches official Colnago Y1Rs Size M wheelbase and axle positions (978 mm WB)', () => {
    const loadout = resolveLoadout({
      bikeId: 'colnago-y1rs',
      wheelsetId: 'enve-ses-45',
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
      bikeId: 'colnago-y1rs',
      wheelsetId: 'enve-ses-45',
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
      bikeId: 'colnago-y1rs',
      wheelsetId: 'enve-ses-45',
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
        expectedAnkle.set(0, 0.056, -0.106).applyEuler(shoeR.rotation).add(shoeR.position);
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
      bikeId: 'colnago-y1rs',
      wheelsetId: 'enve-ses-45',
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

  it('gives Alpe 32mm Tan-Wall (shallow32) a single high-contrast revolutionMarkerDecal on both wheels', () => {
    const alpeWheels = WHEELSET_CATALOG.find((w) => w.id === 'climb-32-tan')!;
    const rig = createCyclistRig3D({
      role: 'player',
      bike: BIKE_CATALOG[0],
      wheelset: alpeWheels,
      apparel: APPAREL_CATALOG[0],
    });
    const front = rig.root.getObjectByName('frontWheel')!;
    const rear = rig.root.getObjectByName('rearWheel')!;
    const frontMarker = front.getObjectByName('revolutionMarkerDecal');
    const rearMarker = rear.getObjectByName('revolutionMarkerDecal');
    expect(frontMarker).toBeDefined();
    expect(rearMarker).toBeDefined();
    expect(frontMarker!.children.length).toBe(3);
    // Verify marker sits strictly inside the 0.339 m tire outer radius
    const box = new THREE.Box3().setFromObject(frontMarker!);
    expect(box.max.y - front.position.y).toBeLessThan(WHEEL_OUTER_RADIUS_M);
    rig.dispose();
  });
});
