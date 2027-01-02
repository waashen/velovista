import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DEFAULT_LOADOUT, resolveLoadoutPhysics } from '../data/garageCatalog';
import { RIDER_STYLE_CATALOG, resolveRiderStyle } from '../data/riderStyles';
import {
  createRiderPoseBlendState,
  solveRiderPose,
  type RiderPosePreset,
} from '../core/dynamics/riderPose';
import { computePostureCdaMultiplier, inferRiderPosture } from '../services/physicsEngine';
import { createCyclistRig3D } from '../engine3d';

const BB = { x: 0, y: 0.268, z: -0.08 };
const ALL_POSTURES: RiderPosePreset[] = ['cruise', 'climb', 'climb-stand', 'sprint', 'tuck', 'offbike'];

function dist3(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

describe('Cycling biomechanics & RiderStyleProfile archetypes', () => {
  it('defines valid biomechanical archetypes with custom SVG graphics and no exposed pro names/photos', () => {
    expect(RIDER_STYLE_CATALOG.map((s) => s.id)).toEqual(['power-climber', 'aero-bullet']);

    for (const style of RIDER_STYLE_CATALOG) {
      expect(style.name.length).toBeGreaterThan(3);
      expect(style.crankLengthM).toBeGreaterThanOrEqual(0.15);
      expect(style.crankLengthM).toBeLessThanOrEqual(0.175);
      expect(style.cdaModifier).toBeGreaterThanOrEqual(0.85);
      expect(style.cdaModifier).toBeLessThanOrEqual(1.1);
      expect(style.avatarUrl).toBe(`/images/styles/${style.id}.svg`);
      expect('referencePros' in style).toBe(false);
      expect('proPhotos' in style).toBe(false);
    }
  });

  it('calibrates seated BDC knee extension (138–146°) & natural toe-down foot pitch to r/bikefit benchmarks', () => {
    for (const style of RIDER_STYLE_CATALOG) {
      const bdc = solveRiderPose(createRiderPoseBlendState(), 1.0, {
        crankAngle: Math.PI, // right leg at 6 o'clock BDC
        cadenceRpm: 88,
        powerW: 210,
        ftpW: 220,
        gradePct: 0,
        leanRad: 0,
        elapsedTime: 0,
        posture: 'cruise',
        bbPosition: BB,
        style,
      });
      expect(
        bdc.jointAngles.kneeExtensionDeg,
        `${style.id} BDC knee`,
      ).toBeGreaterThanOrEqual(136);
      expect(
        bdc.jointAngles.kneeExtensionDeg,
        `${style.id} BDC knee`,
      ).toBeLessThanOrEqual(147);
      expect(
        bdc.jointAngles.footPitchDeg,
        `${style.id} BDC foot pitch`,
      ).toBeGreaterThanOrEqual(13);
      expect(
        bdc.jointAngles.footPitchDeg,
        `${style.id} BDC foot pitch`,
      ).toBeLessThanOrEqual(32);
    }
  });

  it('distinguishes Power All-Rounder and Aero Bullet profiles cleanly', () => {
    const pogacar = resolveRiderStyle('power-climber');
    const remco = resolveRiderStyle('aero-bullet');

    const solve = (style: typeof pogacar, posture: RiderPosePreset, crankAngle = Math.PI / 2) =>
      solveRiderPose(createRiderPoseBlendState(), 1.0, {
        crankAngle,
        cadenceRpm: posture === 'tuck' ? 0 : 90,
        powerW: posture === 'sprint' ? 760 : 200,
        ftpW: 220,
        gradePct: posture === 'tuck' ? -8 : posture === 'climb' || posture === 'climb-stand' ? 9 : 0,
        leanRad: 0,
        elapsedTime: 0,
        posture,
        bbPosition: BB,
        style,
      });

    // Aero Bullet: lowest torsoAngleDeg, narrowest shoulders, lowest effective CdA
    const remcoCruise = solve(remco, 'cruise');
    const pogCruise = solve(pogacar, 'cruise');
    expect(remcoCruise.jointAngles.torsoAngleDeg).toBeLessThan(pogCruise.jointAngles.torsoAngleDeg);
    expect(remco.shoulderWidthM).toBeLessThan(pogacar.shoulderWidthM);
    const remcoPhys = resolveLoadoutPhysics({ ...DEFAULT_LOADOUT, styleId: 'aero-bullet' });
    const pogPhys = resolveLoadoutPhysics({ ...DEFAULT_LOADOUT, styleId: 'power-climber' });
    expect(remcoPhys.baseCda).toBeLessThan(pogPhys.baseCda);
    expect(remco.pelvicRockScale).toBeLessThan(pogacar.pelvicRockScale);
    expect(remco.anklingAmpRad).toBeLessThan(pogacar.anklingAmpRad);
    // Legacy style IDs safely fall back to default style
    expect(resolveRiderStyle('mountain-spinner').id).toBe('power-climber');
  });

  it('cleanly separates out-of-the-saddle climbing (hoods, upright) from true bunch sprinting (drops, flat, whip)', () => {
    for (const style of RIDER_STYLE_CATALOG) {
      const climbStand = solveRiderPose(createRiderPoseBlendState(), 1.0, {
        crankAngle: Math.PI / 2,
        cadenceRpm: 72,
        powerW: 340,
        ftpW: 220,
        gradePct: 10.5,
        leanRad: 0,
        elapsedTime: 0,
        posture: 'climb-stand',
        bbPosition: BB,
        style,
      });
      const sprint = solveRiderPose(createRiderPoseBlendState(), 1.0, {
        crankAngle: Math.PI / 2,
        cadenceRpm: 112,
        powerW: 780,
        ftpW: 220,
        gradePct: 0,
        leanRad: 0,
        elapsedTime: 0,
        posture: 'sprint',
        bbPosition: BB,
        style,
      });

      // Climb-stand: hoods, upright torso, higher hips, moderate sway
      expect(climbStand.arms[0].handPos.y).toBeGreaterThan(0.82);
      expect(climbStand.jointAngles.torsoAngleDeg).toBeGreaterThan(36);

      // Sprint: deep drops, flat crouch (>= 18° flatter), further-forward pelvis, ~2× bike whip
      expect(sprint.arms[0].handPos.y).toBeLessThan(0.78);
      expect(sprint.jointAngles.torsoAngleDeg).toBeLessThan(26);
      expect(climbStand.jointAngles.torsoAngleDeg - sprint.jointAngles.torsoAngleDeg).toBeGreaterThanOrEqual(18);
      expect(sprint.torsoPos.z - climbStand.torsoPos.z).toBeGreaterThan(0.04);
      expect(climbStand.torsoPos.y - sprint.torsoPos.y).toBeGreaterThan(0.015);
      expect(sprint.jointAngles.elbowAngleDeg).toBeGreaterThan(60);
      expect(sprint.jointAngles.elbowAngleDeg).toBeLessThan(120);
      expect(Math.abs(sprint.bikeRollRad) / Math.max(0.001, Math.abs(climbStand.bikeRollRad))).toBeGreaterThan(1.6);
    }

    expect(
      inferRiderPosture({ powerW: 320, cadenceRpm: 72, gradePct: 10, speedKmh: 16, ftpWatts: 220 }),
    ).toBe('climb-stand');
    expect(computePostureCdaMultiplier('climb-stand')).toBeGreaterThan(
      computePostureCdaMultiplier('sprint'),
    );
  });

  it('swings the bike opposite the pushing foot at bottom dead center in stand and sprint modes', () => {
    for (const style of RIDER_STYLE_CATALOG) {
      for (const posture of ['climb-stand', 'sprint'] as const) {
        const powerW = posture === 'sprint' ? 780 : 340;
        const cadenceRpm = posture === 'sprint' ? 112 : 72;
        const gradePct = posture === 'sprint' ? 0 : 10.5;

        const rightBdc = solveRiderPose(createRiderPoseBlendState(), 1.0, {
          crankAngle: Math.PI,
          cadenceRpm,
          powerW,
          ftpW: 220,
          gradePct,
          leanRad: 0,
          elapsedTime: 0,
          posture,
          bbPosition: BB,
          style,
        });
        const leftBdc = solveRiderPose(createRiderPoseBlendState(), 1.0, {
          crankAngle: 0,
          cadenceRpm,
          powerW,
          ftpW: 220,
          gradePct,
          leanRad: 0,
          elapsedTime: 0,
          posture,
          bbPosition: BB,
          style,
        });

        // Right BDC (a = PI): right foot (-X) at bottom -> bike swings left (+X, bikeRoll < 0), hips shift right (-X)
        expect(rightBdc.legs[0].footPos.y, `${style.id} ${posture} right foot lower`).toBeLessThan(
          rightBdc.legs[1].footPos.y,
        );
        expect(rightBdc.bikeRollRad, `${style.id} ${posture} right BDC bike roll`).toBeLessThan(-0.05);
        expect(-0.9 * Math.sin(rightBdc.bikeRollRad)).toBeGreaterThan(0.045);
        expect(rightBdc.torsoPos.x, `${style.id} ${posture} right BDC hip counter-shift`).toBeLessThan(0);

        // Left BDC (a = 0): left foot (+X) at bottom -> bike swings right (-X, bikeRoll > 0), hips shift left (+X)
        expect(leftBdc.legs[1].footPos.y, `${style.id} ${posture} left foot lower`).toBeLessThan(
          leftBdc.legs[0].footPos.y,
        );
        expect(leftBdc.bikeRollRad, `${style.id} ${posture} left BDC bike roll`).toBeGreaterThan(0.05);
        expect(-0.9 * Math.sin(leftBdc.bikeRollRad)).toBeLessThan(-0.045);
        expect(leftBdc.torsoPos.x, `${style.id} ${posture} left BDC hip counter-shift`).toBeGreaterThan(0);

        // Full-revolution anti-correlation guard: total rider lateral roll strictly counter-phases bikeRollRad
        const steps = 16;
        const riderRolls: number[] = [];
        const bikeRolls: number[] = [];
        for (let k = 0; k < steps; k++) {
          const p = solveRiderPose(createRiderPoseBlendState(), 1.0, {
            crankAngle: (k / steps) * Math.PI * 2,
            cadenceRpm,
            powerW,
            ftpW: 220,
            gradePct,
            leanRad: 0,
            elapsedTime: 0,
            posture,
            bbPosition: BB,
            style,
          });
          riderRolls.push(p.torsoRot.z + p.lumbarRot.z + p.thoracicRot.z);
          bikeRolls.push(p.bikeRollRad);
        }
        const meanR = riderRolls.reduce((s, v) => s + v, 0) / steps;
        const meanB = bikeRolls.reduce((s, v) => s + v, 0) / steps;
        let dot = 0;
        let cov = 0;
        let varR = 0;
        let varB = 0;
        for (let k = 0; k < steps; k++) {
          dot += riderRolls[k] * bikeRolls[k];
          const dr = riderRolls[k] - meanR;
          const db = bikeRolls[k] - meanB;
          cov += dr * db;
          varR += dr * dr;
          varB += db * db;
        }
        const pearson = cov / Math.sqrt(varR * varB);
        expect(dot, `${style.id} ${posture} rider/bike roll dot`).toBeLessThan(0);
        expect(pearson, `${style.id} ${posture} rider/bike roll correlation`).toBeLessThan(-0.95);
      }
    }
  });

  it('maintains valid articulated cervical neck, clavicle lengths, and finite angles across all rider styles and postures', () => {
    for (const style of RIDER_STYLE_CATALOG) {
      for (const posture of ALL_POSTURES) {
        const pose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
          crankAngle: Math.PI / 2,
          cadenceRpm: posture === 'tuck' || posture === 'offbike' ? 0 : 90,
          powerW: posture === 'sprint' ? 760 : posture === 'climb-stand' ? 350 : 190,
          ftpW: 220,
          gradePct: posture === 'tuck' ? -7 : posture === 'climb-stand' ? 10 : posture === 'climb' ? 7 : 0,
          leanRad: 0,
          elapsedTime: 0.6,
          posture,
          bbPosition: BB,
          style,
        });

        for (const val of Object.values(pose.jointAngles)) {
          expect(Number.isFinite(val)).toBe(true);
        }
        expect(pose.jointAngles.kneeExtensionDeg).toBeGreaterThan(40);
        expect(pose.jointAngles.kneeExtensionDeg).toBeLessThan(180);
        expect(pose.jointAngles.elbowAngleDeg).toBeGreaterThan(30);
        expect(pose.jointAngles.elbowAngleDeg).toBeLessThan(180);

        // Articulated cervical neck always rises cleanly out of collar at exact constant length
        expect(dist3(pose.neckBasePos, pose.neckTopPos)).toBeCloseTo(pose.neckLengthM, 3);
        expect(pose.neckTopPos.y).toBeGreaterThan(pose.neckBasePos.y);

        // Preserve natural mentocervical angle across all 6 styles x 5 riding postures
        if (posture !== 'offbike') {
          const relExtDeg = ((pose.neckRotX - pose.headGearWorldRot.x) * 180) / Math.PI;
          expect(relExtDeg, `${style.id} ${posture} rel AO extension`).toBeGreaterThanOrEqual(12);
          expect(relExtDeg, `${style.id} ${posture} rel AO extension`).toBeLessThanOrEqual(32);
        }

        // Exact clavicle length (SC -> AC), AC-over-GH separation, articulated wrist joint (0.216m forearm + 0.026m wrist->palm), and non-hyperextended arm IK
        for (const arm of pose.arms) {
          expect(dist3(arm.clavicleStartPos, arm.acromionPos)).toBeCloseTo(arm.clavicleLengthM, 3);
          expect(dist3(arm.acromionPos, arm.shoulderPos)).toBeCloseTo(0.0267, 3);
          const acMinusGh = {
            x: arm.acromionPos.x - arm.shoulderPos.x,
            y: arm.acromionPos.y - arm.shoulderPos.y,
            z: arm.acromionPos.z - arm.shoulderPos.z,
          };
          const acSupDot =
            acMinusGh.x * pose.thoracicSuperiorDir.x +
            acMinusGh.y * pose.thoracicSuperiorDir.y +
            acMinusGh.z * pose.thoracicSuperiorDir.z;
          expect(acSupDot).toBeGreaterThan(0.015);
          expect(dist3(arm.shoulderPos, arm.elbowPos)).toBeCloseTo(0.291, 3);
          expect(dist3(arm.elbowPos, arm.wristPos)).toBeCloseTo(0.257, 3);
          expect(dist3(arm.wristPos, arm.handPos)).toBeCloseTo(0.026, 3);
          expect(dist3(arm.shoulderPos, arm.wristPos)).toBeLessThanOrEqual(0.548);
        }
        expect(pose.jointAngles.wristAngleDeg).toBeGreaterThan(100);
        expect(pose.jointAngles.wristAngleDeg).toBeLessThanOrEqual(180);
      }
    }
  });

  it('aligns C7-T1 dorsally with smooth cervical slope and models 4-joint shoulder complex (SC/AC/GH/ST)', () => {
    const pog = resolveRiderStyle('power-climber');
    const solveP = (posture: RiderPosePreset, crankAngle = Math.PI / 2) =>
      solveRiderPose(createRiderPoseBlendState(), 1.0, {
        crankAngle,
        cadenceRpm: posture === 'tuck' || posture === 'offbike' ? 0 : 90,
        powerW: posture === 'sprint' ? 780 : posture === 'climb-stand' ? 350 : 200,
        ftpW: 220,
        gradePct: posture === 'tuck' ? -8 : posture === 'climb-stand' ? 10 : 0,
        leanRad: 0,
        elapsedTime: 0.5,
        posture,
        bbPosition: BB,
        style: pog,
      });

    // Helper: forward kinematics matching SkinnedMesh spine chain for spineRest(u)
    const spineRestLocal = (u: number) =>
      new THREE.Vector3(
        0,
        0.245 * u + Math.sin(u * Math.PI) * 0.044,
        0.475 * u - Math.sin(u * Math.PI) * 0.012,
      );
    const fkThoracic = (pose: ReturnType<typeof solveP>, pLocal: THREE.Vector3) => {
      const pL = spineRestLocal(0.24);
      const pT = spineRestLocal(0.68);
      const v = pLocal.clone().sub(pT);
      v.applyEuler(new THREE.Euler(pose.thoracicRot.x, pose.thoracicRot.y, pose.thoracicRot.z, 'XYZ'));
      v.add(pT).sub(pL);
      v.applyEuler(new THREE.Euler(pose.lumbarRot.x, pose.lumbarRot.y, pose.lumbarRot.z, 'XYZ'));
      v.add(pL);
      v.applyEuler(new THREE.Euler(pose.torsoRot.x, pose.torsoRot.y, pose.torsoRot.z, 'XYZ'));
      return v.add(new THREE.Vector3(pose.torsoPos.x, pose.torsoPos.y, pose.torsoPos.z));
    };

    const cruise = solveP('cruise');
    const tuck = solveP('tuck');
    const offbike = solveP('offbike');

    // Dorsal C7-T1 placement: neckBasePos strictly dorsal to thoracic spine centerline at u = 0.94
    for (const p of [cruise, tuck, offbike]) {
      const c94 = fkThoracic(p, spineRestLocal(0.94));
      const d = new THREE.Vector3(
        p.neckBasePos.x - c94.x,
        p.neckBasePos.y - c94.y,
        p.neckBasePos.z - c94.z,
      );
      const dorsDot = d.dot(
        new THREE.Vector3(p.thoracicDorsalDir.x, p.thoracicDorsalDir.y, p.thoracicDorsalDir.z),
      );
      expect(dorsDot).toBeGreaterThan(0.018);

      // Ventral SC placement: sternumPos strictly ventral to thoracic spine centerline at u = 0.88
      const c88 = fkThoracic(p, spineRestLocal(0.88));
      const sd = new THREE.Vector3(
        p.sternumPos.x - c88.x,
        p.sternumPos.y - c88.y,
        p.sternumPos.z - c88.z,
      );
      const ventDot = sd.dot(
        new THREE.Vector3(p.thoracicDorsalDir.x, p.thoracicDorsalDir.y, p.thoracicDorsalDir.z),
      );
      expect(ventDot).toBeLessThan(-0.035);
    }

    // Smooth cervical elevation above horizontal (no vertical periscope kink in flat postures)
    const neckElevDeg = (p: ReturnType<typeof solveP>) => {
      const dy = p.neckTopPos.y - p.neckBasePos.y;
      const horiz = Math.hypot(p.neckTopPos.x - p.neckBasePos.x, p.neckTopPos.z - p.neckBasePos.z);
      return (Math.atan2(dy, horiz) * 180) / Math.PI;
    };
    expect(neckElevDeg(cruise)).toBeLessThan(45);
    expect(neckElevDeg(tuck)).toBeLessThan(35);
    expect(neckElevDeg(offbike)).toBeGreaterThan(75);

    // MVDP photo-calibrated head/face downward pitch: +22° Climb, +23° Cruise, +25° Stand, +33° Tuck, +36° Sprint; level Off-Bike
    for (const preset of ['cruise', 'climb', 'climb-stand', 'sprint', 'tuck'] as const) {
      const p = solveP(preset);
      expect(p.headGearWorldRot.x, `${preset} head pitch should be in MVDP range`).toBeGreaterThanOrEqual(0.35);
      expect(p.headGearWorldRot.x, `${preset} head pitch should be in MVDP range`).toBeLessThanOrEqual(0.68);
    }
    expect(solveP('sprint').headGearWorldRot.x).toBeGreaterThan(cruise.headGearWorldRot.x);
    expect(tuck.headGearWorldRot.x).toBeGreaterThan(cruise.headGearWorldRot.x);
    expect(Math.abs(offbike.headGearWorldRot.x)).toBeLessThan(0.05);

    // 2:1 scapulohumeral rhythm: upward rotation higher when reaching forward vs arms-down offbike
    expect(cruise.arms[0].scapulaUpwardRotDeg).toBeGreaterThanOrEqual(15);
    expect(tuck.arms[0].scapulaUpwardRotDeg).toBeGreaterThanOrEqual(15);
    expect(offbike.arms[0].scapulaUpwardRotDeg).toBeLessThanOrEqual(10);

    // Verify unified 7-bone upper-body SkinnedMesh replaced separate rigid shoulder/scapula meshes
    const rig = createCyclistRig3D({ role: 'player', style: resolveRiderStyle('power-climber') });
    expect(rig.apparel?.jersey.getObjectByName('jerseyScapulaR')).toBeUndefined();
    expect(rig.apparel?.jersey.getObjectByName('jerseyClavicleR')).toBeInstanceOf(THREE.Bone);
    expect(rig.apparel?.jersey.getObjectByName('jerseyClavicleL')).toBeInstanceOf(THREE.Bone);
    expect(rig.apparel?.jersey.getObjectByName('jerseyUpperArmR')).toBeInstanceOf(THREE.Bone);
    expect(rig.apparel?.jersey.getObjectByName('jerseyUpperArmL')).toBeInstanceOf(THREE.Bone);

    const clavR = rig.body!.getObjectByName('bodyClavicleR')!;
    const clavL = rig.body!.getObjectByName('bodyClavicleL')!;
    const armR = rig.body!.getObjectByName('bodyUpperArmR')!;
    const armL = rig.body!.getObjectByName('bodyUpperArmL')!;
    const prevQuats: Array<THREE.Quaternion | null> = [null, null, null, null];
    const trackedBones = [clavR, clavL, armR, armL];
    for (let i = 0; i < 16; i++) {
      rig.update(1.0, {
        crankAngle: (i / 16) * Math.PI * 2,
        wheelAngle: i * 0.5,
        cadenceRpm: 112,
        powerW: 780,
        ftpW: 220,
        gradePct: 0,
        leanRad: 0,
        drafting: false,
        elapsedTime: i * 0.1,
        posture: 'sprint',
      });
      for (let b = 0; b < trackedBones.length; b++) {
        const obj = trackedBones[b];
        if (prevQuats[b]) {
          expect(Math.abs(obj.quaternion.dot(prevQuats[b]!))).toBeGreaterThan(0.9);
        }
        prevQuats[b] = obj.quaternion.clone();
      }
    }
    rig.dispose();
  });

  it('deforms upper torso & jersey via 5 posture/arm-flex morph targets, couples collar to neck, and exposes wrist joints', () => {
    const rig = createCyclistRig3D({
      role: 'player',
      style: resolveRiderStyle('power-climber'),
    });
    const bodyTorso = rig.body!.getObjectByName('bodyTorso') as THREE.Mesh;
    const jerseyShell = rig.apparel!.jersey.getObjectByName('jerseyShell') as THREE.Mesh;
    expect(bodyTorso.geometry.morphAttributes.position).toHaveLength(13);
    expect(bodyTorso.geometry.morphAttributes.normal).toHaveLength(13);
    expect(jerseyShell.geometry.morphAttributes.position).toHaveLength(5);
    expect(jerseyShell.geometry.morphAttributes.normal).toHaveLength(5);
    expect(rig.apparel!.jersey.getObjectByName('jerseyCollar')).toBeDefined();
    expect(rig.apparel!.jersey.getObjectByName('jerseyCollarYoke')).toBeUndefined();
    expect(rig.body!.getObjectByName('bodyWristR')).toBeDefined();
    expect(rig.body!.getObjectByName('bodyWristL')).toBeDefined();

    // Verify bare neck is NEVER covered by jerseyCollar across all postures
    const collarMesh = rig.apparel!.jersey.getObjectByName('jerseyCollar')!;
    const collarCenter = new THREE.Vector3();
    for (const posture of ['cruise', 'climb-stand', 'sprint', 'tuck', 'offbike'] as const) {
      rig.update(1.0, {
        crankAngle: Math.PI / 2,
        wheelAngle: 0,
        cadenceRpm: posture === 'tuck' || posture === 'offbike' ? 0 : 90,
        powerW: posture === 'sprint' ? 780 : posture === 'climb-stand' ? 350 : 200,
        ftpW: 220,
        gradePct: posture === 'tuck' ? -8 : posture === 'climb-stand' ? 10 : 0,
        leanRad: 0,
        drafting: false,
        elapsedTime: 0.5,
        posture,
      });
      rig.root.updateMatrixWorld(true);
      const pose = rig.getLastPose!()!;
      const collarBox = new THREE.Box3().setFromObject(collarMesh);
      collarBox.getCenter(collarCenter);
      const neckDir = new THREE.Vector3(
        pose.neckTopPos.x - pose.neckBasePos.x,
        pose.neckTopPos.y - pose.neckBasePos.y,
        pose.neckTopPos.z - pose.neckBasePos.z,
      ).normalize();
      const neckBase = new THREE.Vector3(pose.neckBasePos.x, pose.neckBasePos.y, pose.neckBasePos.z);
      const alongNeck = collarCenter.clone().sub(neckBase).dot(neckDir);
      expect(alongNeck, `${posture} collar covers bottom of neck`).toBeGreaterThan(0.004);
      expect(alongNeck, `${posture} collar stops below upper neck`).toBeLessThan(0.03);
    }

    // Sprint peaks aeroHunch (index 1) in 1:1 lockstep between bodyTorso & jerseyShell
    rig.update(1.0, {
      crankAngle: Math.PI / 2,
      wheelAngle: 0,
      cadenceRpm: 112,
      powerW: 780,
      ftpW: 220,
      gradePct: 0,
      leanRad: 0,
      drafting: false,
      elapsedTime: 0.5,
      posture: 'sprint',
    });
    expect(bodyTorso.morphTargetInfluences![1]).toBeGreaterThan(0.8);
    expect(jerseyShell.morphTargetInfluences![1]).toBeCloseTo(bodyTorso.morphTargetInfluences![1], 5);
    // Asymmetric sprint arm-flex morphs (index 3 = R, index 4 = L) in 1:1 lockstep with jerseyShell
    expect(bodyTorso.morphTargetInfluences![3]).not.toBeCloseTo(bodyTorso.morphTargetInfluences![4], 2);
    expect(jerseyShell.morphTargetInfluences![3]).toBeCloseTo(bodyTorso.morphTargetInfluences![3], 5);
    expect(jerseyShell.morphTargetInfluences![4]).toBeCloseTo(bodyTorso.morphTargetInfluences![4], 5);

    // Standing climb peaks uprightExtend (index 2) in 1:1 lockstep
    rig.update(1.0, {
      crankAngle: Math.PI / 2,
      wheelAngle: 0,
      cadenceRpm: 72,
      powerW: 340,
      ftpW: 220,
      gradePct: 10.5,
      leanRad: 0,
      drafting: false,
      elapsedTime: 0.5,
      posture: 'climb-stand',
    });
    expect(bodyTorso.morphTargetInfluences![2]).toBeGreaterThan(0.65);
    expect(jerseyShell.morphTargetInfluences![2]).toBeCloseTo(bodyTorso.morphTargetInfluences![2], 5);

    // Canonical 21-bone humanoid SkinnedMesh body, 8-bone jersey shell, & 5-bone unified bib shorts shell (all disjoint!)
    expect(bodyTorso).toBeInstanceOf(THREE.SkinnedMesh);
    expect(jerseyShell).toBeInstanceOf(THREE.SkinnedMesh);
    const bibShortsShell = rig.apparel!.shorts.getObjectByName('bibShortsShell') as THREE.SkinnedMesh;
    expect(bibShortsShell).toBeInstanceOf(THREE.SkinnedMesh);
    const bodySkel = (bodyTorso as THREE.SkinnedMesh).skeleton;
    const jerseySkel = (jerseyShell as THREE.SkinnedMesh).skeleton;
    const shortsSkel = bibShortsShell.skeleton;
    expect(bodySkel.bones).toHaveLength(21);
    expect(jerseySkel.bones).toHaveLength(8);
    expect(shortsSkel.bones).toHaveLength(5);
    for (const b of bodySkel.bones) {
      expect(jerseySkel.bones).not.toContain(b);
      expect(shortsSkel.bones).not.toContain(b);
    }
    // Guard against identity boneInverses regression (matrixWorld must be updated before bind!)
    for (const skel of [bodySkel, jerseySkel, shortsSkel]) {
      const invLumbar = new THREE.Vector3().setFromMatrixPosition(skel.boneInverses[1]);
      const invThoracic = new THREE.Vector3().setFromMatrixPosition(skel.boneInverses[2]);
      expect(invLumbar.z).toBeLessThan(-0.1);
      expect(invThoracic.z).toBeLessThan(-0.25);
    }

    // Verify finite normalized skin weights summing to 1.0
    for (const mesh of [bodyTorso, jerseyShell, bibShortsShell]) {
      const sw = mesh.geometry.attributes.skinWeight as THREE.BufferAttribute;
      expect(sw).toBeDefined();
      for (let i = 0; i < sw.count; i++) {
        const sum = sw.getX(i) + sw.getY(i) + sw.getZ(i) + sw.getW(i);
        expect(Number.isFinite(sum)).toBe(true);
        expect(sum).toBeCloseTo(1, 5);
      }
    }

    // Real sagittal bend + alternating axial counter-twist & lateral side-bend phase-locked to BDC whip
    const spRightBdc = solveRiderPose(createRiderPoseBlendState(), 1.0, {
      crankAngle: Math.PI,
      cadenceRpm: 112,
      powerW: 780,
      ftpW: 220,
      gradePct: 0,
      leanRad: 0,
      elapsedTime: 0,
      posture: 'sprint',
      bbPosition: BB,
      style: resolveRiderStyle('power-climber'),
    });
    const spLeftBdc = solveRiderPose(createRiderPoseBlendState(), 1.0, {
      crankAngle: 0,
      cadenceRpm: 112,
      powerW: 780,
      ftpW: 220,
      gradePct: 0,
      leanRad: 0,
      elapsedTime: 0,
      posture: 'sprint',
      bbPosition: BB,
      style: resolveRiderStyle('power-climber'),
    });
    const standPose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
      crankAngle: Math.PI / 2,
      cadenceRpm: 72,
      powerW: 340,
      ftpW: 220,
      gradePct: 10.5,
      leanRad: 0,
      elapsedTime: 0,
      posture: 'climb-stand',
      bbPosition: BB,
      style: resolveRiderStyle('power-climber'),
    });
    const offbikePose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
      crankAngle: 0,
      cadenceRpm: 0,
      powerW: 0,
      ftpW: 220,
      gradePct: 0,
      leanRad: 0,
      elapsedTime: 0,
      posture: 'offbike',
      bbPosition: BB,
      style: resolveRiderStyle('power-climber'),
    });
    expect(spRightBdc.lumbarRot.x + spRightBdc.thoracicRot.x).toBeGreaterThan(0.14);
    expect(standPose.lumbarRot.x + standPose.thoracicRot.x).toBeLessThan(-0.14);
    expect(offbikePose.lumbarRot.x + offbikePose.thoracicRot.x).toBeLessThan(-0.2);
    expect(spRightBdc.thoracicRot.y).toBeGreaterThan(0);
    expect(spLeftBdc.thoracicRot.y).toBeLessThan(0);
    expect(spRightBdc.thoracicRot.z).toBeGreaterThan(0);
    expect(spLeftBdc.thoracicRot.z).toBeLessThan(0);
    const livePose = rig.getLastPose?.();
    expect(livePose?.styleId).toBe('power-climber');
    expect(livePose?.crankLengthM).toBe(0.165);
    expect(rig.body?.getObjectByName('bodyNeck')).toBeInstanceOf(THREE.Bone);
    expect(rig.body?.getObjectByName('bodyHead')).toBeInstanceOf(THREE.Bone);
    expect(rig.apparel?.jersey.getObjectByName('jerseyNeck')).toBeInstanceOf(THREE.Bone);
    expect(rig.apparel?.jersey.getObjectByName('sleeveRight')).toBeUndefined();
    expect(rig.apparel?.jersey.getObjectByName('jerseyShoulderR')).toBeUndefined();
    rig.dispose();
  });

  it('drives asymmetric clavicle heave & thoracic yaw during bunch sprints', () => {
    const powerClimber = resolveRiderStyle('power-climber');
    const aeroBullet = resolveRiderStyle('aero-bullet');

    const spRightBdc = solveRiderPose(createRiderPoseBlendState(), 1.0, {
      crankAngle: Math.PI,
      cadenceRpm: 112,
      powerW: 780,
      ftpW: 220,
      gradePct: 0,
      leanRad: 0,
      elapsedTime: 0,
      posture: 'sprint',
      bbPosition: BB,
      style: powerClimber,
    });
    const spLeftBdc = solveRiderPose(createRiderPoseBlendState(), 1.0, {
      crankAngle: 0,
      cadenceRpm: 112,
      powerW: 780,
      ftpW: 220,
      gradePct: 0,
      leanRad: 0,
      elapsedTime: 0,
      posture: 'sprint',
      bbPosition: BB,
      style: powerClimber,
    });
    expect(spRightBdc.torsoRot.y).toBeGreaterThan(0);
    expect(spLeftBdc.torsoRot.y).toBeLessThan(0);
    expect(spRightBdc.torsoRot.z).toBeGreaterThan(0);
    expect(spLeftBdc.torsoRot.z).toBeLessThan(0);
    expect(spRightBdc.arms[0].clavicleElevationDeg).toBeGreaterThan(
      spRightBdc.arms[1].clavicleElevationDeg,
    );
    expect(spLeftBdc.arms[0].clavicleElevationDeg).toBeLessThan(
      spLeftBdc.arms[1].clavicleElevationDeg,
    );

    const aeroSprint = solveRiderPose(createRiderPoseBlendState(), 1.0, {
      crankAngle: Math.PI,
      cadenceRpm: 112,
      powerW: 780,
      ftpW: 220,
      gradePct: 0,
      leanRad: 0,
      elapsedTime: 0,
      posture: 'sprint',
      bbPosition: BB,
      style: aeroBullet,
    });
    expect(Math.abs(spRightBdc.torsoRot.y)).toBeGreaterThan(Math.abs(aeroSprint.torsoRot.y));

    const aeroCruise = solveRiderPose(createRiderPoseBlendState(), 1.0, {
      crankAngle: 0,
      cadenceRpm: 90,
      powerW: 280,
      ftpW: 220,
      gradePct: 0,
      leanRad: 0,
      elapsedTime: 0,
      posture: 'cruise',
      bbPosition: BB,
      style: aeroBullet,
    });
    expect(aeroCruise.arms[0].clavicleProtractionDeg).toBeGreaterThan(3);
    expect(aeroCruise.arms[1].clavicleProtractionDeg).toBeGreaterThan(3);

    // Out-of-the-saddle Stand posture keeps shoulders relaxed/depressed (never shrugging)
    for (const style of RIDER_STYLE_CATALOG) {
      const standPose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
        crankAngle: 0,
        cadenceRpm: 68,
        powerW: 340,
        ftpW: 220,
        gradePct: 9.5,
        leanRad: 0,
        elapsedTime: 0,
        posture: 'climb-stand',
        bbPosition: BB,
        style,
      });
      expect(standPose.arms[0].clavicleElevationDeg, `${style.id} right clavicle relaxed`).toBeLessThan(0);
      expect(standPose.arms[1].clavicleElevationDeg, `${style.id} left clavicle relaxed`).toBeLessThan(0);
    }
  });

  it('enforces osteological hip/pelvis FK, 3D leg IK bone rigidity, saddle clearance, and BDC obliquity', () => {
    for (const style of RIDER_STYLE_CATALOG) {
      for (const posture of ALL_POSTURES) {
        const crankAngle = posture === 'sprint' ? Math.PI / 2 : Math.PI;
        const pose = solveRiderPose(createRiderPoseBlendState(), 1.0, {
          crankAngle,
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

        // Constant skeletal inter-HJC width (0.180 m) across ALL 6 styles x 6 postures
        expect(dist3(pose.legs[0].hipPos, pose.legs[1].hipPos)).toBeCloseTo(0.18, 4);

        // Exact 3D 2-bone leg IK bone rigidity (even under ±12° sprint bike whip!)
        for (const leg of pose.legs) {
          expect(dist3(leg.hipPos, leg.kneePos)).toBeCloseTo(style.thighLengthM, 3);
          expect(dist3(leg.kneePos, leg.anklePos)).toBeCloseTo(style.shinLengthM, 3);
          // Greater trochanter sits ~40 mm outboard of HJC
          expect(dist3(leg.hipPos, leg.trochanterPos)).toBeCloseTo(0.0398, 3);
        }

        // Dorsal L5-S1 sacrum sits strictly superior to Mid-HJC
        const midHjcY = (pose.legs[0].hipPos.y + pose.legs[1].hipPos.y) * 0.5;
        expect(pose.sacrumPos.y).toBeGreaterThan(midHjcY + 0.04);

        // Seated zero-saddle-clipping invariant
        if (posture === 'cruise' || posture === 'climb' || posture === 'tuck') {
          expect(pose.ischialPos.y).toBeGreaterThanOrEqual(0.884 + pose.saddleCompY - 0.008);
        }
      }

      // In-phase pelvic obliquity at right BDC (crankAngle = PI): right hip drops below left
      const bdc = solveRiderPose(createRiderPoseBlendState(), 1.0, {
        crankAngle: Math.PI,
        cadenceRpm: 88,
        powerW: 210,
        ftpW: 220,
        gradePct: 0,
        leanRad: 0,
        elapsedTime: 0,
        posture: 'cruise',
        bbPosition: BB,
        style,
      });
      expect(bdc.torsoRot.z).toBeGreaterThan(0);
      expect(bdc.legs[0].hipPos.y).toBeLessThan(bdc.legs[1].hipPos.y);
    }

    // Verify actual skinned pelvis vertices of unified bibShortsShell clear bikeSaddle bottom across cruise, climb & tuck
    const rig = createCyclistRig3D({
      role: 'player',
      style: resolveRiderStyle('power-climber'),
    });
    const saddle = rig.root.getObjectByName('bikeSaddle')!;
    const bibShorts = rig.apparel!.shorts.getObjectByName('bibShortsShell') as THREE.SkinnedMesh;
    const posAttr = bibShorts.geometry.attributes.position as THREE.BufferAttribute;
    const siAttr = bibShorts.geometry.attributes.skinIndex as THREE.BufferAttribute;
    const swAttr = bibShorts.geometry.attributes.skinWeight as THREE.BufferAttribute;
    const skel = bibShorts.skeleton;
    const vBase = new THREE.Vector3();
    const vTemp = new THREE.Vector3();
    const vWorld = new THREE.Vector3();
    for (const posture of ['cruise', 'climb', 'tuck'] as const) {
      rig.update(1.0, {
        crankAngle: Math.PI / 2,
        wheelAngle: 0,
        cadenceRpm: posture === 'tuck' ? 0 : 90,
        powerW: 200,
        ftpW: 220,
        gradePct: posture === 'tuck' ? -8 : posture === 'climb' ? 7 : 0,
        leanRad: 0,
        drafting: false,
        elapsedTime: 0.5,
        posture,
      });
      rig.root.updateMatrixWorld(true);
      const saddleBox = new THREE.Box3().setFromObject(saddle);
      let pelvisMinY = Infinity;
      for (let i = 0; i < posAttr.count; i++) {
        if (siAttr.getX(i) !== 0 || swAttr.getX(i) < 0.7) continue;
        vBase.fromBufferAttribute(posAttr, i);
        if (vBase.z > 0.06) continue;
        vWorld.set(0, 0, 0);
        for (let k = 0; k < 4; k++) {
          const w = swAttr.getComponent(i, k);
          if (w === 0) continue;
          const bi = siAttr.getComponent(i, k);
          vTemp.copy(vBase).applyMatrix4(skel.boneInverses[bi]).applyMatrix4(skel.bones[bi].matrixWorld);
          vWorld.addScaledVector(vTemp, w);
        }
        if (vWorld.y < pelvisMinY) pelvisMinY = vWorld.y;
      }
      expect(pelvisMinY, `${posture} pelvis minY vs saddle minY`).toBeGreaterThan(saddleBox.min.y);
    }
    rig.dispose();
  });

  it('applies dynamic cornering posture (knee flare, drops/lower CG, counter-lean, neck turn, and descending coast outside-pedal-down)', () => {
    const bb = { x: 0, y: 0.268, z: 0 };
    const runPose = (overrides: {
      leanRad: number;
      cadenceRpm?: number;
      gradePct?: number;
      crankAngle?: number;
      powerW?: number;
    }) => {
      const state = createRiderPoseBlendState();
      return solveRiderPose(state, 1, {
        crankAngle: overrides.crankAngle ?? Math.PI * 0.5,
        cadenceRpm: overrides.cadenceRpm ?? 85,
        powerW: overrides.powerW ?? 180,
        ftpW: 250,
        gradePct: overrides.gradePct ?? 0,
        leanRad: overrides.leanRad,
        elapsedTime: 1,
        posture: 'auto',
        role: 'player',
        bbPosition: bb,
      });
    };

    const straight = runPose({ leanRad: 0 });
    const leftTurn = runPose({ leanRad: -0.36 });
    const rightTurn = runPose({ leanRad: 0.36 });

    // 1. Inside knee flares toward corner apex, outside knee tucks toward centerline
    expect(leftTurn.legs[1].kneePos.x).toBeGreaterThan(straight.legs[1].kneePos.x);
    expect(leftTurn.legs[0].kneePos.x).toBeGreaterThan(straight.legs[0].kneePos.x);
    expect(rightTurn.legs[0].kneePos.x).toBeLessThan(straight.legs[0].kneePos.x);
    expect(rightTurn.legs[1].kneePos.x).toBeLessThan(straight.legs[1].kneePos.x);

    // 2. Deep seated lean blends hands smoothly into Drops and lowers CG
    expect(leftTurn.handGrip).toBe('drops');
    expect(leftTurn.cornerDropFactor).toBeGreaterThan(0.8);
    expect(leftTurn.arms[0].handPos.y).toBeLessThan(straight.arms[0].handPos.y);

    // 3. Upper-body counter-lean (opposite leanRad) and cervical neck turn into apex
    expect(leftTurn.lumbarRot.z + leftTurn.thoracicRot.z).toBeGreaterThan(
      straight.lumbarRot.z + straight.thoracicRot.z,
    );
    expect(leftTurn.neckTopPos.x).toBeGreaterThan(leftTurn.neckBasePos.x);
    expect(rightTurn.neckTopPos.x).toBeLessThan(rightTurn.neckBasePos.x);

    // 4. Outside pedal down ONLY when cadence is 0 AND descending
    const leftCoast = runPose({ leanRad: -0.3, cadenceRpm: 0, gradePct: -5, crankAngle: 0.4 });
    expect(leftCoast.cornerCoastFactor).toBeGreaterThan(0.95);
    expect(leftCoast.legs[0].footPos.y).toBeLessThan(leftCoast.legs[1].footPos.y);

    const rightCoast = runPose({ leanRad: 0.3, cadenceRpm: 0, gradePct: -5, crankAngle: 2.6 });
    expect(rightCoast.cornerCoastFactor).toBeGreaterThan(0.95);
    expect(rightCoast.legs[1].footPos.y).toBeLessThan(rightCoast.legs[0].footPos.y);

    const pedalingDescent = runPose({ leanRad: -0.3, cadenceRpm: 85, gradePct: -5, crankAngle: 0.4 });
    expect(pedalingDescent.cornerCoastFactor).toBe(0);
    expect(pedalingDescent.effectiveCrankAngle).toBeCloseTo(0.4, 6);

    const coastingClimb = runPose({ leanRad: -0.3, cadenceRpm: 0, gradePct: 4, crankAngle: 0.4 });
    expect(coastingClimb.cornerCoastFactor).toBe(0);
    expect(coastingClimb.effectiveCrankAngle).toBeCloseTo(0.4, 6);
  });
});
