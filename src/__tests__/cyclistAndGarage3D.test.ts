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
