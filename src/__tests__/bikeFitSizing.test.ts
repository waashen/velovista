import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  BIKE_FRAME_SIZES,
  BIKE_FRAME_SIZE_CHART,
  DEFAULT_BODY_MEASUREMENTS,
  DEFAULT_FEMALE_BODY_MEASUREMENTS,
  resolveBikeFit,
} from '../core/dynamics/bikeFitSizing';
import { createRiderPoseBlendState, solveRiderPose } from '../core/dynamics/riderPose';
import { resolveLoadout } from '../data/garageCatalog';
import { resolveRiderStyle } from '../data/riderStyles';
import { WHEEL_OUTER_RADIUS_M, createCyclistRig3D } from '../engine3d';

const ALL_POSTURES = ['cruise', 'climb', 'climb-stand', 'sprint', 'tuck', 'offbike'] as const;

describe('Anthropometric bike frame sizing & dynamic fit (Canyon PPS / Colnago Y1Rs / SL8)', () => {
  it('produces zero deltas at the Size M default (180 / 84.5 / 59.5 cm)', () => {
    const fit = resolveBikeFit(DEFAULT_BODY_MEASUREMENTS, resolveRiderStyle('power-climber'));
    expect(fit.recommendedSize).toBe('M');
    expect(fit.activeSize).toBe('M');
    expect(fit.proportionProfile).toBe('balanced');
    expect(fit.deltaStackM).toBe(0);
    expect(fit.deltaReachM).toBe(0);
    expect(fit.deltaStemM).toBeCloseTo(0, 5);
    expect(fit.saddleDeltaY).toBeCloseTo(0, 5);
    expect(fit.saddleDeltaZ).toBeCloseTo(0, 5);
    expect(fit.legScale).toBe(1);
    expect(fit.armScale).toBe(1);
    expect(fit.torsoScale).toBe(1);
    expect(fit.lemondSaddleHeightMm).toBe(Math.round(845 * 0.883));
  });

  it('recommends XS, S, M, L, XL monotonically across rider height and inseam brackets', () => {
    const samples: Array<[number, number, number, string]> = [
      [163, 75.5, 54, 'XS'],
      [172, 80.5, 57, 'S'],
      [179, 84.5, 59.5, 'M'],
      [186.5, 89.0, 62, 'L'],
      [195, 94.0, 65, 'XL'],
    ];

    let prevStack = 0;
    let prevReach = 0;
    for (const [h, ins, arm, expected] of samples) {
      const fit = resolveBikeFit({ heightCm: h, inseamCm: ins, armLengthCm: arm });
      expect(fit.recommendedSize, `${h}/${ins}`).toBe(expected);
      expect(fit.spec.stackMm).toBeGreaterThan(prevStack);
      expect(fit.spec.reachMm).toBeGreaterThan(prevReach);
      prevStack = fit.spec.stackMm;
      prevReach = fit.spec.reachMm;
    }
  });

  it('applies Canyon PPS proportion tie-breaking and arm-length stem/spacer tuning', () => {
    // Same borderline height (182 cm): leggy biases down, long-torso biases up
    const leggy = resolveBikeFit({ heightCm: 182, inseamCm: 89.0, armLengthCm: 58.0 });
    const longTorso = resolveBikeFit({ heightCm: 182, inseamCm: 81.5, armLengthCm: 62.5 });
    expect(leggy.proportionProfile).toBe('leggy');
    expect(longTorso.proportionProfile).toBe('long-torso');
    expect(BIKE_FRAME_SIZES.indexOf(leggy.recommendedSize)).toBeLessThanOrEqual(
      BIKE_FRAME_SIZES.indexOf(longTorso.recommendedSize),
    );
    expect(leggy.spacerAdjMm).toBeGreaterThan(0);

    // Same height/inseam: longer arms produce longer stem than shorter arms
    const shortArms = resolveBikeFit({ heightCm: 178, inseamCm: 83.5, armLengthCm: 53.5 });
    const longArms = resolveBikeFit({ heightCm: 178, inseamCm: 83.5, armLengthCm: 64.5 });
    expect(longArms.stemMm).toBeGreaterThan(shortArms.stemMm);
    expect(shortArms.spacerAdjMm).toBeGreaterThanOrEqual(longArms.spacerAdjMm);
  });

  it('solves valid BDC knee angles and reachable 2-bone arm IK across all 5 frame sizes x 6 postures', () => {
    const style = resolveRiderStyle('power-climber');
    const presets: Record<(typeof BIKE_FRAME_SIZES)[number], { heightCm: number; inseamCm: number; armLengthCm: number }> = {
      XS: { heightCm: 163, inseamCm: 75.5, armLengthCm: 54 },
      S: { heightCm: 172, inseamCm: 80.5, armLengthCm: 57 },
      M: { heightCm: 178, inseamCm: 83.5, armLengthCm: 59 },
      L: { heightCm: 186.5, inseamCm: 89.0, armLengthCm: 62 },
      XL: { heightCm: 195, inseamCm: 94.0, armLengthCm: 65 },
    };

    for (const sz of BIKE_FRAME_SIZES) {
      const fit = resolveBikeFit({ ...presets[sz], frameSize: sz }, style);
      const bb = { x: 0, y: fit.bbY, z: -0.08 };

      for (const posture of ALL_POSTURES) {
        const pose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
          crankAngle: Math.PI, // BDC right leg
          cadenceRpm: posture === 'tuck' || posture === 'offbike' ? 0 : 88,
          powerW: posture === 'sprint' ? 760 : 200,
          ftpW: 220,
          gradePct: posture === 'tuck' ? -8 : posture === 'climb-stand' ? 10 : 0,
          leanRad: 0,
          elapsedTime: 0.4,
          posture,
          bbPosition: bb,
          style,
          bikeFit: fit,
        });

        for (const v of Object.values(pose.jointAngles)) {
          expect(Number.isFinite(v), `${sz} ${posture}`).toBe(true);
        }
        if (posture === 'cruise') {
          expect(pose.jointAngles.kneeExtensionDeg, `${sz} cruise BDC knee`).toBeGreaterThanOrEqual(134);
          expect(pose.jointAngles.kneeExtensionDeg, `${sz} cruise BDC knee`).toBeLessThanOrEqual(150);
        }
        for (const arm of pose.arms) {
          const dReach = Math.hypot(
            arm.wristPos.x - arm.shoulderPos.x,
            arm.wristPos.y - arm.shoulderPos.y,
            arm.wristPos.z - arm.shoulderPos.z,
          );
          expect(dReach, `${sz} ${posture} arm reach`).toBeLessThanOrEqual(
            fit.upperArmLenM + fit.forearmLenM + 0.002,
          );
        }
      }
    }
  });

  it('resizes Velo S-Aero SL8 and Alpe Climber 3D frames monotonically across XS–XL with zero NaNs and constant 700c wheels', () => {
    for (const bikeId of ['velo-sl8', 'alpe-sl'] as const) {
      const loadout = resolveLoadout({ bikeId, wheelsetId: 'enve-ses-45', apparelId: 'pro-raglan-navy' });
      let prevFrontZ = -Infinity;
      let prevSaddleY = -Infinity;

      for (const sz of BIKE_FRAME_SIZES) {
        const spec = BIKE_FRAME_SIZE_CHART[sz];
        const rig = createCyclistRig3D({
          role: 'player',
          bike: loadout.bike,
          wheelset: loadout.wheelset,
          apparel: loadout.apparel,
          style: loadout.style,
          bodyFit: {
            heightCm: (spec.heightMinCm + spec.heightMaxCm) * 0.5,
            inseamCm: (spec.inseamMinCm + spec.inseamMaxCm) * 0.5,
            armLengthCm: ((spec.heightMinCm + spec.heightMaxCm) * 0.5) * 0.3315,
            frameSize: sz,
          },
        });
        rig.root.updateMatrixWorld(true);

        const frontWheel = rig.root.getObjectByName('frontWheel')!;
        const saddle = rig.root.getObjectByName('bikeSaddle')!;
        expect(frontWheel.position.z).toBeGreaterThan(prevFrontZ);
        expect(saddle.position.y).toBeGreaterThan(prevSaddleY);
        prevFrontZ = frontWheel.position.z;
        prevSaddleY = saddle.position.y;
        expect(WHEEL_OUTER_RADIUS_M).toBeCloseTo(0.339, 3);

        // Zero NaNs across all meshes
        rig.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.BufferGeometry) {
            const pos = obj.geometry.attributes.position;
            if (pos) {
              for (let i = 0; i < pos.array.length; i++) {
                expect(Number.isFinite(pos.array[i])).toBe(true);
              }
            }
          }
        });
        rig.dispose();
      }
    }
  });

  it('provides smaller default body measurements and narrower handlebar width for female riders', () => {
    const male = resolveBikeFit(undefined, undefined, 'male');
    const female = resolveBikeFit(undefined, undefined, 'female');
    expect(female.measurements.heightCm).toBe(DEFAULT_FEMALE_BODY_MEASUREMENTS.heightCm);
    expect(female.measurements.heightCm).toBeLessThan(male.measurements.heightCm);
    expect(female.barHalfWidthM).toBeLessThan(male.barHalfWidthM);
  });
});
