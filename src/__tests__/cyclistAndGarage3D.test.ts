import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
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
    const pogi = resolveLoadout({
      bikeId: 'colnago-y1rs',
      wheelsetId: 'enve-ses-45',
      apparelId: 'wc-rainbow',
    });
    const rig = createCyclistRig3D({ role: 'player', ...pogi });

    const radialOutwardMeanDot = (mesh: THREE.Mesh, mode: 'sphere' | 'limbY' | 'torsoZ'): number => {
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      const norm = mesh.geometry.attributes.normal as THREE.BufferAttribute;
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
          // Skip flat end-cap vertices whose normals intentionally point +/-Y
          if (Math.abs(n.y) > 0.9) continue;
          v.y = 0;
          if (v.lengthSq() < 1e-6) continue;
          v.normalize();
        } else {
          // Torso wraps along curved spine in (Y, Z) from (0, 0, 0) to (0, 0.245, 0.475)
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
      ['riderHead', 'sphere'],
      ['helmetOuterShell', 'sphere'],
      ['bodyTorso', 'torsoZ'],
      ['jerseyShell', 'torsoZ'],
      ['thighRight', 'limbY'],
      ['thighLeft', 'limbY'],
      ['bibShortRight', 'limbY'],
      ['bibShortLeft', 'limbY'],
      ['calfRight', 'limbY'],
      ['calfLeft', 'limbY'],
      ['sockRight', 'limbY'],
      ['sockLeft', 'limbY'],
      ['upperArmRight', 'limbY'],
      ['upperArmLeft', 'limbY'],
      ['sleeveRight', 'limbY'],
      ['sleeveLeft', 'limbY'],
      ['forearmRight', 'limbY'],
      ['forearmLeft', 'limbY'],
    ];

    for (const [name, mode] of checks) {
      const mesh = rig.root.getObjectByName(name) as THREE.Mesh | undefined;
      expect(mesh, `Missing mesh ${name}`).toBeInstanceOf(THREE.Mesh);
      const meanDot = radialOutwardMeanDot(mesh!, mode);
      expect(meanDot, `Expected outward normals on ${name}, got ${meanDot.toFixed(3)}`).toBeGreaterThan(0.7);
    }

    rig.dispose();
  });

  it('strictly separates the anatomical cyclist body from wearable jersey, shorts, socks, shoes, gloves, helmet, and eyewear', () => {
    const pogi = resolveLoadout({
      bikeId: 'colnago-y1rs',
      wheelsetId: 'enve-ses-45',
      apparelId: 'wc-rainbow',
    });
    const rig = createCyclistRig3D({ role: 'player', ...pogi });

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

    expect(bodyMeshes.size).toBeGreaterThan(15);
    expect(apparelMeshes.size).toBeGreaterThan(25);

    // Zero shared mesh instances between body and apparel
    for (const mesh of bodyMeshes) {
      expect(apparelMeshes.has(mesh)).toBe(false);
    }

    // Complete anatomical parts live inside body
    for (const part of ['riderHead', 'bodyTorso', 'thighRight', 'thighLeft', 'calfRight', 'calfLeft', 'footRight', 'footLeft', 'handRight', 'handLeft']) {
      expect(body.getObjectByName(part), `Body missing ${part}`).toBeDefined();
    }

    // Disjoint wearable categories live inside apparel
    expect(apparel.jersey.getObjectByName('jerseyShell')).toBeDefined();
    expect(apparel.jersey.getObjectByName('sleeveRight')).toBeDefined();
    expect(apparel.jersey.getObjectByName('raceDossard')).toBeDefined();
    expect(apparel.shorts.getObjectByName('bibShortRight')).toBeDefined();
    expect(apparel.shorts.getObjectByName('bibWaistShell')).toBeDefined();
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
});
