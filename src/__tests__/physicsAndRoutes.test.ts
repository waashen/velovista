import { describe, expect, it } from 'vitest';
import { BUILT_IN_ROUTES, BUILT_IN_WORKOUTS, YOUTUBE_POV_PRESETS } from '../data/presets';
import { resolveLoadoutPhysics } from '../data/garageCatalog';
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
  ROAD_TIRE_SECTION_MM,
  WHEEL_700C_BSD_MM,
  WHEEL_700C_CIRCUMFERENCE_M,
  WHEEL_700C_OUTER_DIAMETER_M,
  WHEEL_700C_OUTER_RADIUS_M,
  computeAirDensity,
  computePostureCdaMultiplier,
  computeReferenceSpeedKmh,
  computeWheelAngularVelocityRadPerSec,
  computeWheelCadenceRpm,
  inferRiderPosture,
  solveSteadyStateSpeedMps,
  stepBikePhysics,
} from '../services/physicsEngine';
import { computeTargetPlaybackRate, extractYouTubeVideoId } from '../services/videoSync';
import {
  isClosedRouteLoop,
  parseGpxToRoute,
  resolveRouteDistance,
  sampleRouteAtDistance,
} from '../services/routeEngine';
import { computeWorkoutTargetWatts, getWorkoutStepAt } from '../services/workoutEngine';

describe('Cycling physics & video speed sync', () => {
  it('produces slower climbing speed than flat speed at the same wattage', () => {
    const flatRef = computeReferenceSpeedKmh(0, 200, 75);
    const climbRef = computeReferenceSpeedKmh(7, 200, 75);
    const descentRef = computeReferenceSpeedKmh(-4, 200, 75);

    expect(flatRef).toBeGreaterThan(climbRef);
    expect(descentRef).toBeGreaterThan(flatRef);
  });

  it('coasts down to pause when pedaling stops', () => {
    let state = { speedMps: 6 };
    for (let i = 0; i < 40; i++) {
      state = stepBikePhysics(state, { powerW: 0, cadenceRpm: 0, gradePct: 0 }, 0.1);
    }
    expect(state.speedMps).toBe(0);
    expect(computeTargetPlaybackRate(0.5, 30, false)).toBe(0);
  });

  it('clamps playback rate within [0.2, 2.5]', () => {
    expect(computeTargetPlaybackRate(5, 35, false)).toBe(0.2);
    expect(computeTargetPlaybackRate(95, 25, false)).toBe(2.5);
    expect(computeTargetPlaybackRate(30, 30, false)).toBe(1);
  });

  it('locks playback rate to 1.0x when unlinked from power', () => {
    expect(computeTargetPlaybackRate(0, 30, false, true)).toBe(1);
    expect(computeTargetPlaybackRate(5, 35, true, true)).toBe(1);
    expect(computeTargetPlaybackRate(70, 25, false, true)).toBe(1);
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
    expect(route.segments.length).toBe(2);
  });

  it('gives every built-in route a closed real-world GPS loop matching its distance', () => {
    for (const route of BUILT_IN_ROUTES) {
      expect(isClosedRouteLoop(route)).toBe(true);
      expect(route.points.length).toBeGreaterThan(100);
      let perimeterM = 0;
      for (let i = 0; i < route.points.length; i++) {
        const pt = route.points[i];
        expect(pt.lat).toBeGreaterThanOrEqual(-90);
        expect(pt.lat).toBeLessThanOrEqual(90);
        expect(pt.lon).toBeGreaterThanOrEqual(-180);
        expect(pt.lon).toBeLessThanOrEqual(180);
        if (i > 0) {
          const prev = route.points[i - 1];
          perimeterM += haversineMeters(prev.lat!, prev.lon!, pt.lat!, pt.lon!);
        }
      }
      const first = route.points[0];
      const last = route.points[route.points.length - 1];
      expect(haversineMeters(first.lat!, first.lon!, last.lat!, last.lon!)).toBeLessThan(5);
      expect(Math.abs(perimeterM - route.distanceM) / route.distanceM).toBeLessThan(0.02);
    }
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
      bikeId: 'cyber-z1',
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
  it('defines ISO/ETRTO 700×28c outer wheel dimensions from 622 mm BSD', () => {
    expect(WHEEL_700C_BSD_MM).toBe(622);
    expect(ROAD_TIRE_SECTION_MM).toBe(28);
    expect(WHEEL_700C_OUTER_DIAMETER_M).toBeCloseTo(0.678, 6);
    expect(WHEEL_700C_OUTER_RADIUS_M).toBeCloseTo(0.339, 6);
    expect(WHEEL_700C_CIRCUMFERENCE_M).toBeCloseTo(Math.PI * 0.678, 6);
  });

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
});
