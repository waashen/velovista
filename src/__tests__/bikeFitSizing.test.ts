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
import { createCyclistRig3D } from '../engine3d';
import { sampleSculptedHeadVertex } from '../engine3d/cyclist/headAndHelmet';

const ALL_POSTURES = ['cruise', 'climb', 'climb-stand', 'sprint', 'tuck', 'offbike'] as const;

describe('Anthropometric bike frame sizing & dynamic fit (XS–XL road geometry)', () => {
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

  it('applies proportion tie-breaking and arm-length stem/spacer tuning', () => {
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

  it('resizes VeloTorq Aero RS and Alpe Climber 3D frames monotonically across XS, M, and XL with finite bounds', () => {
    for (const bikeId of ['velo-aero-rs', 'alpe-sl'] as const) {
      const loadout = resolveLoadout({ bikeId, wheelsetId: 'aero-4556-pro', apparelId: 'pro-raglan-navy' });
      let prevFrontZ = -Infinity;
      let prevSaddleY = -Infinity;

      for (const sz of ['XS', 'M', 'XL'] as const) {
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

        const bounds = new THREE.Box3().setFromObject(rig.root);
        expect(bounds.isEmpty()).toBe(false);
        for (const v of [
          bounds.min.x,
          bounds.min.y,
          bounds.min.z,
          bounds.max.x,
          bounds.max.y,
          bounds.max.z,
        ]) {
          expect(Number.isFinite(v)).toBe(true);
        }
        rig.dispose();
      }
    }
  });

  it('provides 165 cm / XS default body measurements, 360 mm bar floor, and narrower female head sculpt', () => {
    const male = resolveBikeFit(undefined, undefined, 'male');
    const female = resolveBikeFit(undefined, undefined, 'female');
    expect(female.measurements.heightCm).toBe(DEFAULT_FEMALE_BODY_MEASUREMENTS.heightCm);
    expect(female.measurements.heightCm).toBe(165);
    expect(female.recommendedSize).toBe('XS');
    expect(female.barHalfWidthM).toBeCloseTo(0.18, 4);
    expect(female.measurements.heightCm).toBeLessThan(male.measurements.heightCm);
    expect(female.barHalfWidthM).toBeLessThan(male.barHalfWidthM);
    expect(male.upperArmLenM).toBeCloseTo(0.291, 3);
    expect(male.forearmLenM).toBeCloseTo(0.257, 3);
    expect(female.upperArmLenM).toBeCloseTo(0.262, 2);
    expect(female.forearmLenM).toBeCloseTo(0.231, 2);

    const maleCranium = sampleSculptedHeadVertex(Math.PI * 0.5, Math.PI * 0.5, 'male');
    const femaleCranium = sampleSculptedHeadVertex(Math.PI * 0.5, Math.PI * 0.5, 'female');
    expect(femaleCranium.x).toBeLessThan(maleCranium.x);

    const maleJaw = sampleSculptedHeadVertex(Math.PI * 0.78, Math.PI * 0.5, 'male');
    const femaleJaw = sampleSculptedHeadVertex(Math.PI * 0.78, Math.PI * 0.5, 'female');
    expect(femaleJaw.x).toBeLessThan(maleJaw.x);

    // Cleat-to-ankle lever scales proportionally with legScale
    const style = resolveRiderStyle('power-climber');
    const malePose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
      crankAngle: Math.PI / 2,
      cadenceRpm: 90,
      powerW: 200,
      ftpW: 220,
      gradePct: 0,
      leanRad: 0,
      elapsedTime: 0.4,
      posture: 'cruise',
      bbPosition: { x: 0, y: male.bbY, z: -0.08 },
      style,
      bikeFit: male,
    });
    const femalePose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
      crankAngle: Math.PI / 2,
      cadenceRpm: 90,
      powerW: 200,
      ftpW: 220,
      gradePct: 0,
      leanRad: 0,
      elapsedTime: 0.4,
      posture: 'cruise',
      bbPosition: { x: 0, y: female.bbY, z: -0.08 },
      style,
      bikeFit: female,
    });
    const lever = (p: typeof malePose) =>
      Math.hypot(
        p.legs[0].anklePos.x - p.legs[0].footPos.x,
        p.legs[0].anklePos.y - p.legs[0].footPos.y,
        p.legs[0].anklePos.z - p.legs[0].footPos.z,
      );
    const maleLever = lever(malePose);
    const femaleLever = lever(femalePose);
    expect(femaleLever).toBeLessThan(maleLever);
    expect(femaleLever / maleLever).toBeCloseTo(female.legScale, 3);
  });
});
