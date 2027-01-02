import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_ROUTES,
  BUILT_IN_WORKOUTS,
  YOUTUBE_POV_PRESETS,
  buildRouteSparklinePoints,
  resolveRouteThumbnailUrl,
  summarizeRouteSegments,
} from '../data/presets';
import { APPAREL_CATALOG, BIKE_CATALOG, resolveLoadoutPhysics } from '../data/garageCatalog';
import { RIDER_STYLE_CATALOG } from '../data/riderStyles';
import { haversineMeters } from '../utils/geo';
import {
  formatDistance,
  formatElevation,
  formatShortDistance,
  formatSpeedValue,
  formatWeight,
} from '../utils/units';
import {
  AIR_DENSITY,
  WHEEL_700C_CIRCUMFERENCE_M,
  computeAirDensity,
  computePostureCdaMultiplier,
  computeWheelAngularVelocityRadPerSec,
  computeWheelCadenceRpm,
  inferRiderPosture,
  solveSteadyStateSpeedMps,
  stepBikePhysics,
} from '../services/physicsEngine';
import {
  describeYouTubePlayerError,
  extractYouTubeVideoId,
  getStageControlAvailability,
} from '../services/videoSync';
import {
  buildRouteCurveProfile,
  computeAsoClimbCategory,
  computeCornerLeanRad,
  computeRoadBankAngleRad,
  formatClimbCategoryLabel,
  formatSegmentBadgeLabel,
  isClosedRouteLoop,
  parseGpxToRoute,
  resolveRouteDistance,
  sampleCanonicalElevation,
  sampleRouteAtDistance,
  sampleRouteCurvature,
  sampleRouteCurveX,
} from '../services/routeEngine';
import { computeWorkoutTargetWatts, getWorkoutStepAt } from '../services/workoutEngine';
import { getGradeStyle, getHeartRateZone, getPowerZone } from '../services/powerZones';

describe('Cycling physics', () => {
  it('coasts down to zero speed when pedaling stops', () => {
    let state = { speedMps: 6 };
    for (let i = 0; i < 40; i++) {
      state = stepBikePhysics(state, { powerW: 0, cadenceRpm: 0, gradePct: 0 }, 0.1);
    }
    expect(state.speedMps).toBe(0);
  });
});

describe('Routes, GPX parser & YouTube URL extraction', () => {
  it('parses GPX trackpoints into a valid RouteDefinition', () => {
    const gpx = `<?xml version="1.0"?>
      <gpx><trk><trkseg>
        <trkpt lat="46.5000" lon="8.3000"><ele>1000</ele></trkpt>
        <trkpt lat="46.5020" lon="8.3000"><ele>1015</ele></trkpt>
        <trkpt lat="46.5040" lon="8.3000"><ele>1035</ele></trkpt>
        <trkpt lat="46.5060" lon="8.3000"><ele>1050</ele></trkpt>
        <trkpt lat="46.5080" lon="8.3000"><ele>1042</ele></trkpt>
      </trkseg></trk></gpx>`;
    const route = parseGpxToRoute(gpx, 'grimsel_pass.gpx');
    expect(route.name).toBe('grimsel pass');
    expect(route.distanceM).toBeGreaterThan(800);
    expect(route.points.length).toBeGreaterThanOrEqual(5);
    expect(route.isCustomGpx).toBe(true);
    expect(route.segments).toEqual([]);
  });

  it('categorizes climbs with ASO L_km * G%^2 scoring and formats segment badges', () => {
    expect(computeAsoClimbCategory(400, 8)).toBeNull();
    expect(computeAsoClimbCategory(3000, 2.5)).toBeNull();
    expect(computeAsoClimbCategory(Number.NaN, 6)).toBeNull();
    expect(computeAsoClimbCategory(1500, 5)).toBe('cat4');
    expect(computeAsoClimbCategory(3000, 5.5)).toBe('cat3');
    expect(computeAsoClimbCategory(3050, 8.5)).toBe('cat2');
    expect(computeAsoClimbCategory(4050, 8.95)).toBe('cat1');
    expect(computeAsoClimbCategory(13800, 8.1)).toBe('hc');

    expect(formatClimbCategoryLabel('hc')).toBe('HC');
    expect(formatClimbCategoryLabel('cat1')).toBe('CAT 1');
    expect(formatClimbCategoryLabel('cat2')).toBe('CAT 2');
    expect(formatClimbCategoryLabel('cat3')).toBe('CAT 3');
    expect(formatClimbCategoryLabel('cat4')).toBe('CAT 4');
    expect(formatClimbCategoryLabel(undefined)).toBe('');

    expect(formatSegmentBadgeLabel({ type: 'sprint' })).toBe('SPRINT');
    expect(formatSegmentBadgeLabel({ type: 'kom' })).toBe('KOM');
    expect(formatSegmentBadgeLabel({ type: 'kom', climbCategory: 'cat1' })).toBe('CAT 1 KOM');
  });

  it('aligns Grimsel Pass segments to pro cycling criteria while leaving Kyoto unchanged', () => {
    const grimsel = BUILT_IN_ROUTES.find((r) => r.id === 'alpine-sunrise')!;
    expect(grimsel.segments.map((s) => s.id)).toEqual([
      'alp-handegg-sprint',
      'alp-handegg-kom',
      'alp-summit-kom',
    ]);

    for (let i = 0; i < grimsel.segments.length; i++) {
      const seg = grimsel.segments[i];
      expect(seg.startM).toBeGreaterThanOrEqual(200);
      expect(seg.endM).toBeLessThanOrEqual(grimsel.distanceM - 100);
      expect(seg.endM).toBeGreaterThan(seg.startM);
      if (i > 0) {
        expect(seg.startM).toBeGreaterThan(grimsel.segments[i - 1].endM);
      }
    }

    const avgGradePct = (startM: number, endM: number) => {
      const e0 = sampleRouteAtDistance(grimsel, startM).elevationM;
      const e1 = sampleRouteAtDistance(grimsel, endM).elevationM;
      return ((e1 - e0) / (endM - startM)) * 100;
    };

    const [sprint, lowerKom, summitKom] = grimsel.segments;
    const sprintLen = sprint.endM - sprint.startM;
    expect(sprint.type).toBe('sprint');
    expect(sprintLen).toBeGreaterThanOrEqual(200);
    expect(sprintLen).toBeLessThanOrEqual(500);
    expect(Math.abs(avgGradePct(sprint.startM, sprint.endM))).toBeLessThanOrEqual(2.5);
    expect(sprint.endM).toBeLessThan(lowerKom.startM);

    const lowerGrade = avgGradePct(lowerKom.startM, lowerKom.endM);
    expect(lowerKom.type).toBe('kom');
    expect(lowerGrade).toBeGreaterThan(8);
    expect(lowerKom.climbCategory).toBe(
      computeAsoClimbCategory(lowerKom.endM - lowerKom.startM, lowerGrade),
    );
    expect(lowerKom.climbCategory).toBe('cat1');

    const summitGrade = avgGradePct(summitKom.startM, summitKom.endM);
    expect(summitKom.type).toBe('kom');
    expect(summitGrade).toBeGreaterThan(8);
    expect(summitKom.climbCategory).toBe(
      computeAsoClimbCategory(summitKom.endM - summitKom.startM, summitGrade),
    );
    expect(summitKom.climbCategory).toBe('cat2');
    expect(sampleRouteAtDistance(grimsel, summitKom.endM).elevationM).toBeGreaterThan(2145);

    const kyoto = BUILT_IN_ROUTES.find((r) => r.id === 'kyoto-bamboo')!;
    expect(kyoto.segments.map((s) => s.id)).toEqual([
      'kyo-kom-1',
      'kyo-sprint-1',
      'kyo-kom-2',
    ]);
  });

  it('validates built-in route, workout, bike, apparel, and style catalog invariants', () => {
    expect(BUILT_IN_ROUTES.length).toBeGreaterThan(0);
    expect(BUILT_IN_WORKOUTS.length).toBeGreaterThan(0);
    expect(BIKE_CATALOG.length).toBeGreaterThan(0);
    expect(APPAREL_CATALOG.length).toBeGreaterThan(0);
    expect(RIDER_STYLE_CATALOG.length).toBeGreaterThan(0);

    for (const route of BUILT_IN_ROUTES) {
      expect(route.distanceM).toBeGreaterThan(0);
      expect(route.elevationGainM).toBeGreaterThanOrEqual(0);
    }
    for (const workout of BUILT_IN_WORKOUTS) {
      expect(workout.totalSec).toBeGreaterThan(0);
      const blockSum = workout.blocks.reduce((sum, b) => sum + b.durationSec, 0);
      expect(blockSum).toBe(workout.totalSec);
    }
    for (const bike of BIKE_CATALOG) {
      expect(Number.isFinite(bike.weightKg)).toBe(true);
      expect(bike.weightKg).toBeGreaterThan(0);
    }
  });

  it('gives every built-in route a real-world open point-to-point road matching its distance', () => {
    for (const route of BUILT_IN_ROUTES) {
      expect(isClosedRouteLoop(route)).toBe(false);
      expect(route.points.length).toBeGreaterThanOrEqual(150);
      let totalM = 0;
      for (let i = 0; i < route.points.length; i++) {
        const pt = route.points[i];
        expect(pt.lat).toBeGreaterThanOrEqual(-90);
        expect(pt.lat).toBeLessThanOrEqual(90);
        expect(pt.lon).toBeGreaterThanOrEqual(-180);
        expect(pt.lon).toBeLessThanOrEqual(180);
        if (i > 0) {
          const prev = route.points[i - 1];
          totalM += haversineMeters(prev.lat!, prev.lon!, pt.lat!, pt.lon!);
        }
      }
      const first = route.points[0];
      const last = route.points[route.points.length - 1];
      expect(haversineMeters(first.lat!, first.lon!, last.lat!, last.lon!)).toBeGreaterThan(1500);
      expect(Math.abs(totalM - route.distanceM) / route.distanceM).toBeLessThan(0.02);

      // Out-and-back turnaround reverses cleanly after finish
      const pastFinish = resolveRouteDistance(route, route.distanceM + 20);
      expect(pastFinish.lapNumber).toBe(2);
      expect(pastFinish.reversing).toBe(true);
      expect(pastFinish.effectiveDistanceM).toBeCloseTo(route.distanceM - 20, 2);

      const beforeStart = resolveRouteDistance(route, -4.6);
      expect(beforeStart.effectiveDistanceM).toBe(0);
      expect(beforeStart.reversing).toBe(false);
    }
  });

  it('detects closed-loop GPX routes correctly', () => {
    const gpx = `<?xml version="1.0"?>
      <gpx><trk><trkseg>
        <trkpt lat="46.5000" lon="8.3000"><ele>1000</ele></trkpt>
        <trkpt lat="46.5020" lon="8.3020"><ele>1015</ele></trkpt>
        <trkpt lat="46.5000" lon="8.3040"><ele>1020</ele></trkpt>
        <trkpt lat="46.5000" lon="8.3002"><ele>1000</ele></trkpt>
      </trkseg></trk></gpx>`;
    const route = parseGpxToRoute(gpx, 'closed_loop.gpx');
    expect(isClosedRouteLoop(route)).toBe(true);
  });

  it('derives bounded real-GPS 3D road curves and smooth open-route elevation extrapolation', () => {
    const makeTurnRoute = (lonSign: number) => ({
      id: 'turn-test',
      name: 'Turn Test',
      subtitle: '',
      theme: 'alpine' as const,
      distanceM: 600,
      elevationGainM: 0,
      maxGradePct: 0,
      segments: [],
      points: [
        { distanceM: 0, elevationM: 100, gradePct: 0, lat: 46.5, lon: 8.3 },
        { distanceM: 200, elevationM: 102, gradePct: 1, lat: 46.5018, lon: 8.3 },
        { distanceM: 400, elevationM: 104, gradePct: 1, lat: 46.5036, lon: 8.3 + lonSign * 0.0022 },
        { distanceM: 600, elevationM: 106, gradePct: 1, lat: 46.5050, lon: 8.3 + lonSign * 0.0052 },
      ],
    });

    const leftProfile = buildRouteCurveProfile(makeTurnRoute(-1), 'alpine');
    const rightProfile = buildRouteCurveProfile(makeTurnRoute(1), 'alpine');
    expect(leftProfile.hasGps).toBe(true);
    expect(sampleRouteCurveX(leftProfile, 300, 'alpine')).toBeGreaterThan(0);
    expect(sampleRouteCurveX(rightProfile, 300, 'alpine')).toBeLessThan(0);

    // Curvature, superelevation bank angle, and speed-dependent inward corner lean at the turn apex (d = 200 m)
    const leftK = sampleRouteCurvature(leftProfile, 200, 'alpine');
    const rightK = sampleRouteCurvature(rightProfile, 200, 'alpine');
    expect(leftK).toBeGreaterThan(0);
    expect(rightK).toBeLessThan(0);
    expect(computeRoadBankAngleRad(leftK)).toBeGreaterThan(0);
    expect(computeRoadBankAngleRad(rightK)).toBeLessThan(0);
    expect(computeCornerLeanRad(leftK, 10)).toBeLessThan(0);
    expect(computeCornerLeanRad(rightK, 10)).toBeGreaterThan(0);

    // Straightaway => zero curvature, zero bank, zero lean
    expect(computeRoadBankAngleRad(0)).toBe(0);
    expect(computeCornerLeanRad(0, 12)).toBe(0);

    // Speed scaling and hard safety clamps
    expect(Math.abs(computeCornerLeanRad(0.015, 14))).toBeGreaterThan(
      Math.abs(computeCornerLeanRad(0.015, 5)),
    );
    expect(Math.abs(computeCornerLeanRad(0.08, 25))).toBeLessThanOrEqual(0.44);
    expect(Math.abs(computeRoadBankAngleRad(0.08))).toBeLessThanOrEqual(0.13);

    for (const route of BUILT_IN_ROUTES) {
      const profile = buildRouteCurveProfile(route, route.theme);
      expect(profile.hasGps).toBe(true);
      expect(profile.isClosedLoop).toBe(false);
      for (let d = -80; d <= route.distanceM + 80; d += 120) {
        const x = sampleRouteCurveX(profile, d, route.theme);
        expect(Number.isFinite(x)).toBe(true);
        expect(Math.abs(x)).toBeLessThanOrEqual(32);
        const k = sampleRouteCurvature(profile, d, route.theme);
        expect(Number.isFinite(k)).toBe(true);
        expect(Math.abs(computeRoadBankAngleRad(k))).toBeLessThanOrEqual(0.13);
        const ele = sampleCanonicalElevation(route, d);
        expect(Number.isFinite(ele)).toBe(true);
      }
    }

    // Fallback when GPS is missing
    const noGpsProfile = buildRouteCurveProfile(
      {
        ...makeTurnRoute(1),
        points: [
          { distanceM: 0, elevationM: 100, gradePct: 0 },
          { distanceM: 600, elevationM: 106, gradePct: 1 },
        ],
      },
      'alpine',
    );
    expect(noGpsProfile.hasGps).toBe(false);
    expect(Number.isFinite(sampleRouteCurveX(noGpsProfile, 120, 'alpine'))).toBe(true);
  });

  it('preserves GPX lat/lon and uses out-and-back turnaround on open routes', () => {
    const gpx = `<?xml version="1.0"?>
      <gpx><trk><trkseg>
        <trkpt lat="46.5000" lon="8.3000"><ele>1000</ele></trkpt>
        <trkpt lat="46.5020" lon="8.3000"><ele>1015</ele></trkpt>
        <trkpt lat="46.5040" lon="8.3000"><ele>1035</ele></trkpt>
        <trkpt lat="46.5060" lon="8.3000"><ele>1050</ele></trkpt>
        <trkpt lat="46.5080" lon="8.3000"><ele>1065</ele></trkpt>
      </trkseg></trk></gpx>`;
    const route = parseGpxToRoute(gpx, 'open_climb.gpx');
    expect(isClosedRouteLoop(route)).toBe(false);
    expect(route.points[0].lat).toBeCloseTo(46.5, 4);
    expect(route.points[0].lon).toBeCloseTo(8.3, 4);
    expect(route.points[route.points.length - 1].lat).toBeCloseTo(46.508, 4);

    const resolved = resolveRouteDistance(route, route.distanceM + 20);
    expect(resolved.lapNumber).toBe(2);
    expect(resolved.reversing).toBe(true);
    expect(resolved.effectiveDistanceM).toBeCloseTo(route.distanceM - 20, 2);

    const justPast = sampleRouteAtDistance(route, route.distanceM + 20);
    expect(justPast.lat!).toBeGreaterThan(46.507);
    expect(justPast.gradePct).toBeLessThanOrEqual(0);

    const beforeStart = resolveRouteDistance(route, -4.6);
    expect(beforeStart.effectiveDistanceM).toBe(0);
    expect(beforeStart.progress).toBe(0);
    expect(beforeStart.reversing).toBe(false);
    expect(sampleRouteAtDistance(route, -4.6).elevationM).toBe(route.points[0].elevationM);
  });

  it('keeps realistic grades and smooth starting/ending slopes on every real-world route', () => {
    for (const route of BUILT_IN_ROUTES) {
      const startEle = sampleRouteAtDistance(route, 0).elevationM;
      const behindEle = sampleRouteAtDistance(route, -4.6).elevationM;
      expect(Math.abs(behindEle - startEle)).toBeLessThan(1.5);

      for (const pt of route.points) {
        expect(Math.abs(pt.gradePct)).toBeLessThanOrEqual(15);
      }
    }

    const alpineRoute = BUILT_IN_ROUTES.find((r) => r.id === 'alpine-sunrise')!;
    expect(sampleRouteAtDistance(alpineRoute, 0).elevationM).toBeGreaterThan(1400);
    expect(sampleRouteAtDistance(alpineRoute, alpineRoute.distanceM - 1).elevationM).toBeGreaterThan(2100);
  });

  it('extracts YouTube video IDs from common URL formats', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=6g1N9M6g2wU&t=30s')).toBe(
      '6g1N9M6g2wU',
    );
    expect(extractYouTubeVideoId('https://youtu.be/l4p1Y5A_3z0')).toBe('l4p1Y5A_3z0');
    expect(extractYouTubeVideoId('c1h0s5_kQ8E')).toBe('c1h0s5_kQ8E');
    expect(extractYouTubeVideoId('https://example.com/not-youtube')).toBeNull();
  });

  it('configures valid 11-character video IDs for all YouTube POV presets', () => {
    expect(YOUTUBE_POV_PRESETS.length).toBeGreaterThanOrEqual(3);
    for (const preset of YOUTUBE_POV_PRESETS) {
      expect(extractYouTubeVideoId(preset.videoId)).toBe(preset.videoId);
    }
  });
});

describe('Workout stepping engine', () => {
  it('resolves active block progress and completion cleanly', () => {
    const wo = BUILT_IN_WORKOUTS[0];
    const start = getWorkoutStepAt(wo, 0);
    expect(start.isComplete).toBe(false);
    expect(start.blockIndex).toBe(0);
    expect(start.blockRemainingSec).toBe(wo.blocks[0].durationSec);

    const afterFirst = getWorkoutStepAt(wo, wo.blocks[0].durationSec + 5);
    expect(afterFirst.blockIndex).toBe(1);
    expect(afterFirst.blockElapsedSec).toBe(5);

    const done = getWorkoutStepAt(wo, wo.totalSec + 10);
    expect(done.isComplete).toBe(true);

    expect(computeWorkoutTargetWatts(200, 1.0, 110)).toBe(220);
    expect(computeWorkoutTargetWatts(200, 0.1, 100)).toBe(50);
  });
});

describe('Enhanced bike physics, Garage stats & metric/imperial units', () => {
  it('accelerates naturally while coasting down steep descents', () => {
    let state = { speedMps: 5 };
    for (let i = 0; i < 60; i++) {
      state = stepBikePhysics(state, { powerW: 0, cadenceRpm: 0, gradePct: -8 }, 0.1);
    }
    expect(state.speedMps).toBeGreaterThan(8);
  });

  it('reduces air density at altitude and orders posture CdA multipliers correctly', () => {
    expect(computeAirDensity(0)).toBeCloseTo(AIR_DENSITY, 4);
    expect(computeAirDensity(2000)).toBeLessThan(AIR_DENSITY);
    expect(computePostureCdaMultiplier('tuck')).toBeLessThan(computePostureCdaMultiplier('cruise'));
    expect(computePostureCdaMultiplier('sprint')).toBeGreaterThan(
      computePostureCdaMultiplier('cruise'),
    );
    expect(inferRiderPosture({ powerW: 0, cadenceRpm: 0, gradePct: -6, speedKmh: 50 })).toBe('tuck');
    expect(inferRiderPosture({ powerW: 400, cadenceRpm: 95, gradePct: 2, speedKmh: 40, ftpWatts: 220 })).toBe('sprint');
  });

  it('resolves physical weight & CdA from Garage loadouts affecting climbing speed', () => {
    const climber = resolveLoadoutPhysics({
      bikeId: 'alpe-sl',
      wheelsetId: 'climb-32-tan',
      apparelId: 'pro-raglan-navy',
    });
    const heavyAero = resolveLoadoutPhysics({
      bikeId: 'velo-aero-rs',
      wheelsetId: 'pulse-trispoke',
      apparelId: 'pro-raglan-navy',
    });
    expect(climber.bikeWeightKg).toBeLessThan(heavyAero.bikeWeightKg);
    expect(heavyAero.baseCda).toBeLessThan(climber.baseCda);

    let lightState = { speedMps: 4 };
    let heavyState = { speedMps: 4 };
    for (let i = 0; i < 50; i++) {
      lightState = stepBikePhysics(
        lightState,
        { powerW: 250, cadenceRpm: 80, gradePct: 10, bikeWeightKg: climber.bikeWeightKg, cda: climber.baseCda, crr: climber.crr },
        0.1,
      );
      heavyState = stepBikePhysics(
        heavyState,
        { powerW: 250, cadenceRpm: 80, gradePct: 10, bikeWeightKg: heavyAero.bikeWeightKg, cda: heavyAero.baseCda, crr: heavyAero.crr },
        0.1,
      );
    }
    expect(lightState.speedMps).toBeGreaterThan(heavyState.speedMps);
  });

  it('formats metric and imperial units accurately', () => {
    expect(formatSpeedValue(32.18688, 'imperial', 1)).toBe('20.0');
    expect(formatDistance(1609.344, 'imperial', 2)).toBe('1.00 mi');
    expect(formatDistance(10000, 'metric', 1)).toBe('10.0 km');
    expect(formatElevation(1000, 'imperial')).toBe('3281 ft');
    expect(formatWeight(75, 'imperial', 0)).toBe('165 lb');
    expect(formatShortDistance(100, 'imperial')).toBe('328 ft');
    expect(formatShortDistance(2000, 'imperial')).toBe('1.24 mi');
  });

  it('bounds extreme physics inputs and handles GPX edge cases safely', () => {
    const steepUp = stepBikePhysics({ speedMps: 5 }, { powerW: -200, cadenceRpm: 0, gradePct: 40 }, 10);
    const steepDown = stepBikePhysics({ speedMps: 5 }, { powerW: 5000, cadenceRpm: 120, gradePct: -25 }, 10);
    expect(Number.isFinite(steepUp.speedMps)).toBe(true);
    expect(steepUp.speedMps).toBeGreaterThanOrEqual(0);
    expect(steepDown.speedMps).toBeLessThanOrEqual(25);

    expect(() =>
      parseGpxToRoute('<gpx><trk><trkseg><trkpt lat="46.5" lon="8.3"></trkpt></trkseg></trk></gpx>', 'tiny.gpx'),
    ).toThrow();

    const dupGpx = `<?xml version="1.0"?>
      <gpx><trk><trkseg>
        <trkpt lat="46.5000" lon="8.3000"></trkpt>
        <trkpt lat="46.5000" lon="8.3000"></trkpt>
        <trkpt lat="46.5010" lon="8.3000"></trkpt>
      </trkseg></trk></gpx>`;
    const parsed = parseGpxToRoute(dupGpx, 'dup.gpx');
    expect(Number.isFinite(parsed.distanceM)).toBe(true);
    for (const pt of parsed.points) {
      expect(Number.isFinite(pt.gradePct)).toBe(true);
      expect(Number.isFinite(pt.elevationM)).toBe(true);
    }
  });
});

describe('700c wheel kinematics & steady-state speed solver', () => {
  it('computes instantaneous angular velocity and wheel cadence (RPM) from ground speed', () => {
    expect(computeWheelAngularVelocityRadPerSec(0)).toBe(0);
    expect(computeWheelCadenceRpm(0)).toBe(0);
    expect(computeWheelAngularVelocityRadPerSec(-5)).toBe(0);
    expect(computeWheelCadenceRpm(-5)).toBe(0);

    // Exactly 1 rev/s (v = circumference) -> 2π rad/s and 60 RPM
    expect(computeWheelAngularVelocityRadPerSec(WHEEL_700C_CIRCUMFERENCE_M)).toBeCloseTo(
      Math.PI * 2,
      6,
    );
    expect(computeWheelCadenceRpm(WHEEL_700C_CIRCUMFERENCE_M)).toBeCloseTo(60, 6);

    // 10 m/s (36 km/h) on 700×28c wheel -> ~29.50 rad/s, ~281.7 RPM
    expect(computeWheelAngularVelocityRadPerSec(10)).toBeCloseTo(10 / 0.339, 5);
    expect(computeWheelCadenceRpm(10)).toBeCloseTo((10 / WHEEL_700C_CIRCUMFERENCE_M) * 60, 5);

    // Bare 622 mm rim diameter (radius = 0.311 m)
    expect(computeWheelCadenceRpm(10, 0.311)).toBeCloseTo((10 / (2 * Math.PI * 0.311)) * 60, 5);
  });

  it('solves steady-state road speed for pedaling, climbing, sprinting, and coasting aero tuck', () => {
    const cruise = solveSteadyStateSpeedMps({ powerW: 180, cadenceRpm: 82, gradePct: 0, posture: 'cruise' });
    const climb = solveSteadyStateSpeedMps({ powerW: 265, cadenceRpm: 74, gradePct: 7.5, posture: 'climb' });
    const sprint = solveSteadyStateSpeedMps({ powerW: 780, cadenceRpm: 112, gradePct: 0, posture: 'sprint' });
    const tuck = solveSteadyStateSpeedMps({ powerW: 0, cadenceRpm: 0, gradePct: -8.5, posture: 'tuck' });
    const flatCoast = solveSteadyStateSpeedMps({ powerW: 0, cadenceRpm: 0, gradePct: 0, posture: 'cruise' });

    expect(flatCoast).toBe(0);
    expect(climb).toBeGreaterThan(2);
    expect(cruise).toBeGreaterThan(climb);
    expect(sprint).toBeGreaterThan(cruise);
    expect(tuck).toBeGreaterThan(cruise);

    // Lower CdA yields faster flat steady-state speed
    const aeroFast = solveSteadyStateSpeedMps({ powerW: 250, cadenceRpm: 90, gradePct: 0, cda: 0.27, posture: 'cruise' });
    const aeroSlow = solveSteadyStateSpeedMps({ powerW: 250, cadenceRpm: 90, gradePct: 0, cda: 0.35, posture: 'cruise' });
    expect(aeroFast).toBeGreaterThan(aeroSlow);
  });

  it('maintains realistic slow climbing speed (~5.1 km/h) for 165 lb / 165 W on a 13.5% slope', () => {
    const climbInput = {
      powerW: 165,
      cadenceRpm: 58,
      gradePct: 13.5,
      riderWeightKg: 74.84,
      bikeWeightKg: 9,
      posture: 'climb' as const,
    };
    const steadyKmh = solveSteadyStateSpeedMps(climbInput) * 3.6;
    expect(steadyKmh).toBeGreaterThan(4.7);
    expect(steadyKmh).toBeLessThan(5.4);

    let state = { speedMps: 0 };
    for (let i = 0; i < 120; i++) {
      state = stepBikePhysics(state, climbInput, 0.1);
    }
    const steppedKmh = state.speedMps * 3.6;
    expect(steppedKmh).toBeGreaterThan(4.7);
    expect(steppedKmh).toBeLessThan(5.4);
  });
});

describe('Power & heart-rate zones', () => {
  it('computes HR zones relative to maxHrBpm and handles missing/zero HR', () => {
    expect(getHeartRateZone(null, 190)).toBeNull();
    expect(getHeartRateZone(0, 190)).toBeNull();

    // maxHrBpm = 200
    expect(getHeartRateZone(110, 200)?.zone).toBe(1);
    expect(getHeartRateZone(130, 200)?.zone).toBe(2);
    expect(getHeartRateZone(150, 200)?.zone).toBe(3);
    expect(getHeartRateZone(170, 200)?.zone).toBe(4);
    expect(getHeartRateZone(190, 200)?.zone).toBe(5);

    const z1Color = getHeartRateZone(110, 200)?.color;
    const z5Color = getHeartRateZone(190, 200)?.color;
    expect(z1Color).toBeTruthy();
    expect(z5Color).toBeTruthy();
    expect(z1Color).not.toBe(z5Color);

    // Relative to lower maxHrBpm = 170, 155 bpm is Z5
    expect(getHeartRateZone(155, 170)?.zone).toBe(5);
    expect(getHeartRateZone(155, 200)?.zone).toBe(3);
  });

  it('computes power zones Z1-Z6 with distinct colors', () => {
    expect(getPowerZone(100, 200).zone).toBe(1);
    expect(getPowerZone(140, 200).zone).toBe(2);
    expect(getPowerZone(170, 200).zone).toBe(3);
    expect(getPowerZone(200, 200).zone).toBe(4);
    expect(getPowerZone(230, 200).zone).toBe(5);
    expect(getPowerZone(280, 200).zone).toBe(6);

    const colors = new Set([100, 140, 170, 200, 230, 280].map((w) => getPowerZone(w, 200).color));
    expect(colors.size).toBe(6);
  });

  it('classifies road grade colors across descent, flat, moderate, steep, very-steep, and extreme bands', () => {
    const samples = [-4, 0, 3.0, 7.0, 10.0, 15.0].map((g) => getGradeStyle(g));
    expect(samples.map((s) => s.band)).toEqual([
      'descent',
      'flat',
      'moderate',
      'steep',
      'very-steep',
      'extreme',
    ]);
    expect(getGradeStyle(2.9).band).toBe('flat');
    expect(getGradeStyle(14.9).band).toBe('very-steep');
    expect(getGradeStyle(15.0).isExtreme).toBe(true);
    expect(getGradeStyle(20.0).strokeColor).toBeTruthy();

    const colors = new Set(samples.map((s) => s.color));
    expect(colors.size).toBe(samples.length);
    for (const color of colors) {
      expect(color.length).toBeGreaterThan(0);
    }
  });

  it('resolves curated thumbnails, omits custom GPX pictures, and summarizes route segments', () => {
    for (const route of BUILT_IN_ROUTES) {
      const thumbUrl = resolveRouteThumbnailUrl(route);
      expect(thumbUrl).toMatch(/^\/images\/routes\/[a-z0-9-]+\.webp$/);
      const diskPath = path.resolve('public', thumbUrl!.replace(/^\//, ''));
      expect(fs.existsSync(diskPath), `Missing route thumbnail ${diskPath}`).toBe(true);
    }

    expect(resolveRouteThumbnailUrl({ theme: 'coastal' })).toBe(
      '/images/routes/pacific-coastal.webp',
    );
    expect(resolveRouteThumbnailUrl({ theme: 'alpine', isCustomGpx: true })).toBeNull();
    expect(
      resolveRouteThumbnailUrl({
        theme: 'alpine',
        isCustomGpx: true,
        thumbnailUrl: '/images/routes/custom-override.webp',
      }),
    ).toBeNull();

    const grimselSegs = summarizeRouteSegments(BUILT_IN_ROUTES[0]);
    expect(grimselSegs).toHaveLength(3);
    expect(grimselSegs.map((s) => s.badgeLabel)).toEqual(['SPRINT', 'CAT 1 KOM', 'CAT 2 KOM']);
    for (const seg of grimselSegs) {
      expect(seg.startFrac).toBeGreaterThanOrEqual(0);
      expect(seg.endFrac).toBeLessThanOrEqual(1);
      expect(seg.endFrac).toBeGreaterThan(seg.startFrac);
      expect(seg.lengthM).toBeGreaterThan(0);
    }
    expect(grimselSegs[1].avgGradePct).toBeGreaterThan(4);
    expect(grimselSegs[2].avgGradePct).toBeGreaterThan(4);

    const climbSpark = buildRouteSparklinePoints(BUILT_IN_ROUTES[0].points, 240, 32);
    expect(climbSpark).not.toBeNull();
    expect(climbSpark!.linePoints.split(' ').length).toBeLessThanOrEqual(48);
    expect(climbSpark!.areaPath).toMatch(/^M0,32 .* L240,32 Z$/);
    expect(climbSpark!.linePoints).not.toMatch(/NaN|Infinity/);
    expect(climbSpark!.maxEle).toBeGreaterThan(climbSpark!.minEle);

    // Flat 2 m ripple should not stretch full height (uses 60 m minimum vertical span)
    const flatSpark = buildRouteSparklinePoints(
      [
        { distanceM: 0, elevationM: 10, gradePct: 0 },
        { distanceM: 1000, elevationM: 12, gradePct: 0.2 },
        { distanceM: 2000, elevationM: 10, gradePct: -0.2 },
      ],
      240,
      32,
    );
    const ys = flatSpark!.linePoints.split(' ').map((p) => Number(p.split(',')[1]));
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(2);
    expect(buildRouteSparklinePoints([{ distanceM: 0, elevationM: 10, gradePct: 0 }])).toBeNull();

    // UI contract: 2-page switcher gated to curated routes, imageless custom GPX, 2 checkpoints
    const modalSrc = fs.readFileSync(
      path.resolve('src/components/Modals/RouteVideoModal.tsx'),
      'utf8',
    );
    expect(modalSrc).toMatch(/!isCustom\s*&&\s*page === 'overview'\s*&&\s*thumbUrl/);
    expect(modalSrc).toMatch(/!isCustom\s*&&\s*\([\s\S]*Overview[\s\S]*Profile/);
    expect(modalSrc).toMatch(/Assigned 3D Scenic World/);
    expect(modalSrc).toMatch(/YouTube Video or Local MP4 File/);
    expect(modalSrc).toMatch(/Choose Local MP4 \/ MOV File/);
    expect(modalSrc).toMatch(/className="modal-footer"/);
    expect(modalSrc).toMatch(/>\s*Cancel\s*<\/button>/);
    expect(modalSrc).toMatch(/>\s*OK\s*<\/button>/);
    expect(modalSrc).toMatch(/onApply\(/);
  });

  it('ships live YouTube POV presets, supports /live/ URLs, and maps error codes clearly', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/live/GawrHqF4zw0?si=test')).toBe(
      'GawrHqF4zw0',
    );
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=GawrHqF4zw0EXTRA')).toBeNull();

    const presetIds = YOUTUBE_POV_PRESETS.map((p) => p.videoId);
    expect(presetIds).not.toContain('AaQuKnZodis');
    expect(presetIds.length).toBeGreaterThanOrEqual(4);
    for (const preset of YOUTUBE_POV_PRESETS) {
      expect(extractYouTubeVideoId(preset.videoId)).toBe(preset.videoId);
    }

    const err100 = describeYouTubePlayerError(100);
    const err101 = describeYouTubePlayerError(101);
    const err150 = describeYouTubePlayerError(150);
    const err153 = describeYouTubePlayerError(153);
    const err2 = describeYouTubePlayerError(2);
    const errDefault = describeYouTubePlayerError(undefined);
    expect(err101).toBe(err150);
    expect(new Set([err100, err101, err153, err2, errDefault]).size).toBe(5);
    for (const msg of [err100, err101, err153, err2, errDefault]) {
      expect(msg).not.toMatch(/local MP4/i);
    }
  });

  it('disables 3D-only U-Turn, Explore, and 3D Camera controls during YouTube and local MP4 playback', () => {
    expect(getStageControlAvailability('procedural')).toEqual({
      isVideoPlayback: false,
      canUTurn: true,
      canExploreRoute3D: true,
      canCycleCamera3D: true,
    });
    expect(getStageControlAvailability('youtube')).toEqual({
      isVideoPlayback: true,
      canUTurn: false,
      canExploreRoute3D: false,
      canCycleCamera3D: false,
    });
    expect(getStageControlAvailability('local')).toEqual({
      isVideoPlayback: true,
      canUTurn: false,
      canExploreRoute3D: false,
      canCycleCamera3D: false,
    });

    const topBarSrc = fs.readFileSync(
      path.resolve('src/components/Cockpit/TopHeaderBar.tsx'),
      'utf8',
    );
    const bottomSrc = fs.readFileSync(
      path.resolve('src/components/Cockpit/BottomCockpit.tsx'),
      'utf8',
    );
    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');

    expect(topBarSrc).toMatch(/stageControls\.canExploreRoute3D/);
    expect(topBarSrc).toMatch(/stageControls\.canCycleCamera3D/);
    expect(bottomSrc).toMatch(/disabled=\{uTurnDisabled\}/);
    expect(appSrc).toMatch(/uTurnDisabled=\{!stageControls\.canUTurn\}/);
    expect(appSrc).toMatch(/onTriggerUTurn:\s*stageControls\.canUTurn/);
    expect(appSrc).toMatch(/onCycleCamera:\s*stageControls\.canCycleCamera3D/);
  });

  it('guards cockpit shortcuts behind modalOpen, handles Escape from inputs, and applies typed YouTube URL over local drafts', () => {
    const shortcutsSrc = fs.readFileSync(
      path.resolve('src/hooks/useCockpitShortcuts.ts'),
      'utf8',
    );
    const escapeIdx = shortcutsSrc.indexOf("e.key === 'Escape'");
    const inputGuardIdx = shortcutsSrc.indexOf("tag === 'INPUT'");
    expect(escapeIdx).toBeGreaterThan(-1);
    expect(inputGuardIdx).toBeGreaterThan(escapeIdx);
    expect(shortcutsSrc).toMatch(/if\s*\(h\.modalOpen\)/);
    expect(shortcutsSrc).toMatch(/\.quick-tour-card/);

    const modalSrc = fs.readFileSync(
      path.resolve('src/components/Modals/RouteVideoModal.tsx'),
      'utf8',
    );
    expect(modalSrc).toMatch(/if\s*\(trimmedYt\.length > 0\)\s*\{/);
    expect(modalSrc).not.toMatch(/trimmedYt\.length > 0 && draftVideoSource\.kind !== 'local'/);
    expect(modalSrc).toMatch(/role="dialog"/);
    expect(modalSrc).toMatch(/role="radiogroup"/);

    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    expect(appSrc).toMatch(/modalOpen:\s*hasActiveModal/);
    expect(appSrc).toMatch(/cancelPendingRouteChange/);
    expect(appSrc).toMatch(/URL\.revokeObjectURL\(pendingRouteChange\.videoSource\.objectUrl\)/);
  });
});
