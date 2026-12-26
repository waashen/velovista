import { describe, expect, it } from 'vitest';
import { BUILT_IN_ROUTES, BUILT_IN_WORKOUTS } from '../data/presets';
import { DEFAULT_LOADOUT } from '../data/garageCatalog';
import { RideSession, type RideSessionTickInput } from '../core/session/RideSession';
import type { TrainerTelemetry } from '../types/ride';

const baseTelemetry: TrainerTelemetry = {
  powerW: 200,
  cadenceRpm: 88,
  trainerSpeedKmh: 30,
  heartRateBpm: 145,
  connected: true,
  deviceName: 'Test Trainer',
  hrConnected: true,
  hrDeviceName: 'Test HR',
  simModeActive: false,
  controlPointReady: true,
  lastError: null,
  protocol: 'FTMS',
};

function makeInput(overrides: Partial<RideSessionTickInput> = {}): RideSessionTickInput {
  return {
    route: BUILT_IN_ROUTES[0],
    settings: {
      ftpWatts: 220,
      riderWeightKg: 75,
      bikeWeightKg: 9,
      trainerDifficultyPct: 50,
      baseVideoWatts: 190,
      autoPauseEnabled: false,
    },
    loadout: DEFAULT_LOADOUT,
    telemetry: baseTelemetry,
    controlMode: 'SIM',
    ergTargetWatts: 200,
    activeWorkout: null,
    workoutBiasPct: 100,
    simPowerW: 200,
    simCadenceRpm: 88,
    sprintBoostActive: false,
    ghostEnabled: true,
    ghostWatts: 175,
    segmentBests: {},
    ...overrides,
  };
}

describe('RideSession pure domain orchestrator', () => {
  it('tracks start/pause/resume intervals and marks manual laps', () => {
    const route = BUILT_IN_ROUTES[0];
    const session = new RideSession(route, 1000);
    expect(session.state).toBe('idle');

    session.start(1000);
    expect(session.state).toBe('active');
    session.tick(2.0, makeInput(), 3000);
    session.tick(2.0, makeInput(), 5000);

    session.pause(5000);
    expect(session.isPaused).toBe(true);
    session.resume(15000);
    expect(session.pauses).toEqual([{ pausedAtMs: 5000, resumedAtMs: 15000 }]);

    const lap = session.markLap('Lap 1', 'manual', 16000);
    expect(lap).not.toBeNull();
    expect(lap?.avgPowerW).toBe(200);

    const summary = session.finish(route, 18000);
    expect(summary.pauses?.length).toBe(1);
    expect(summary.laps?.length).toBe(1);
    expect(summary.samples.length).toBeGreaterThanOrEqual(4);
  });

  it('auto-pauses on zero pedaling and auto-resumes when pedaling returns', () => {
    const session = new RideSession(BUILT_IN_ROUTES[0], 0);
    session.start(0);
    const idleInput = makeInput({
      settings: { ...makeInput().settings, autoPauseEnabled: true },
      telemetry: { ...baseTelemetry, powerW: 0, cadenceRpm: 0 },
    });
    session.tick(1.5, idleInput, 1500);
    expect(session.state).toBe('active');
    session.tick(2.0, idleInput, 3500);
    expect(session.state).toBe('paused');
    expect(session.autoPaused).toBe(true);

    session.tick(
      0.5,
      makeInput({ settings: { ...makeInput().settings, autoPauseEnabled: true } }),
      5000,
    );
    expect(session.state).toBe('active');
    expect(session.autoPaused).toBe(false);
  });

  it('triggers ERG spiral-of-death relief below 45 RPM and restores at >= 60 RPM', () => {
    const session = new RideSession(BUILT_IN_ROUTES[0], 0);
    session.start(0);
    const lowCad = makeInput({
      controlMode: 'ERG',
      ergTargetWatts: 250,
      telemetry: { ...baseTelemetry, powerW: 210, cadenceRpm: 38 },
    });
    session.tick(1.5, lowCad, 1500);
    session.tick(1.5, lowCad, 3000);
    expect(session.ergReliefActive).toBe(true);
    expect(session.ergReliefTargetWatts).toBe(150);

    const recovered = makeInput({
      controlMode: 'ERG',
      ergTargetWatts: 250,
      telemetry: { ...baseTelemetry, powerW: 200, cadenceRpm: 72 },
    });
    session.tick(2.0, recovered, 5000);
    expect(session.ergReliefActive).toBe(false);
    expect(session.ergReliefTargetWatts).toBeNull();
  });

  it('emits workout laps automatically across block transitions and does not cap >7200 samples', () => {
    const wo = BUILT_IN_WORKOUTS[0];
    const session = new RideSession(BUILT_IN_ROUTES[0], 0);
    session.start(0);

    // Pre-seed 7205 samples to verify no silent shift() truncation occurs
    session.phys.samples = Array.from({ length: 7205 }, (_, i) => ({
      timestampMs: i * 1000,
      elapsedSec: i,
      distanceM: i * 8,
      elevationM: 1000,
      speedKmh: 28.8,
      powerW: 200,
      cadenceRpm: 88,
      heartRateBpm: 145,
    }));
    session.phys.elapsedSec = 7205;
    session.phys.lastSampleAtSec = 7205;

    const ergInput = makeInput({
      controlMode: 'ERG',
      activeWorkout: wo,
      ergTargetWatts: 120,
    });
    session.tick(1.2, ergInput, 7206200);
    expect(session.phys.samples.length).toBe(7206);

    // Advance past first block to confirm workout lap creation
    session.phys.workoutElapsedSec = wo.blocks[0].durationSec - 0.5;
    session.tick(1.0, ergInput, 7207200);
    session.tick(1.0, ergInput, 7208200);
    expect(session.laps.length).toBe(1);
    expect(session.laps[0].trigger).toBe('workout');
  });

  it('exports and restores crash-recovery checkpoints cleanly', () => {
    const route = BUILT_IN_ROUTES[0];
    const session = new RideSession(route, 0);
    session.start(0);
    session.tick(2.0, makeInput(), 2000);
    session.tick(2.0, makeInput(), 4000);
    const checkpoint = session.exportCheckpoint(route.id, 4000);

    const restored = new RideSession(route, 10000);
    restored.restoreCheckpoint(checkpoint, route, 10000);
    expect(restored.state).toBe('paused');
    expect(restored.phys.distanceM).toBeCloseTo(session.phys.distanceM, 5);
    expect(restored.phys.samples.length).toBe(session.phys.samples.length);
  });

  it('records 3-hour (10,800s) rides without truncation or NaN drift', () => {
    const route = BUILT_IN_ROUTES[0];
    const session = new RideSession(route, 0);
    session.start(0);
    const input = makeInput();
    for (let s = 1; s <= 10800; s++) {
      session.tick(1.0, input, s * 1000);
    }
    const summary = session.finish(route, 10800 * 1000);
    expect(summary.samples.length).toBeGreaterThanOrEqual(10800);
    expect(Number.isFinite(summary.distanceM)).toBe(true);
    expect(summary.distanceM).toBeGreaterThan(50000);
    expect(summary.avgPowerW).toBe(200);
    for (let i = 1; i < summary.samples.length; i++) {
      expect(summary.samples[i].elapsedSec).toBeGreaterThan(summary.samples[i - 1].elapsedSec);
    }
  });

  it('sub-steps large dtSec stably and handles finishing while paused', () => {
    const route = BUILT_IN_ROUTES[0];
    const sSingle = new RideSession(route, 0);
    const sFine = new RideSession(route, 0);
    sSingle.start(0);
    sFine.start(0);
    const input = makeInput();

    sSingle.tick(2.0, input, 2000);
    for (let i = 1; i <= 20; i++) sFine.tick(0.1, input, i * 100);
    expect(Math.abs(sSingle.phys.distanceM - sFine.phys.distanceM)).toBeLessThan(0.5);

    sSingle.pause(2000);
    const elapsedBefore = sSingle.phys.elapsedSec;
    sSingle.tick(1.0, input, 5000);
    expect(sSingle.phys.elapsedSec).toBe(elapsedBefore);

    const summary = sSingle.finish(route, 12000);
    expect(summary.pauses).toEqual([{ pausedAtMs: 2000, resumedAtMs: 12000 }]);
  });

  it('sanitizes adversarial NaN/negative telemetry, empty routes, and partial checkpoints', () => {
    const emptyRoute = { ...BUILT_IN_ROUTES[0], points: [], segments: [], distanceM: 0 };
    const session = new RideSession(emptyRoute, 0);
    session.start(0);

    const bad = makeInput({
      route: emptyRoute,
      telemetry: { ...baseTelemetry, powerW: Number.NaN, cadenceRpm: -15, heartRateBpm: null },
    });
    const { hud } = session.tick(1.0, bad, 1000);
    expect(Number.isFinite(hud!.speedKmh)).toBe(true);
    expect(Number.isFinite(hud!.distanceM)).toBe(true);

    // Partial legacy checkpoint missing optional arrays
    session.restoreCheckpoint(
      { routeId: 'legacy', savedAtMs: 5000, state: 'paused', phys: {} as never, pauses: undefined as never, laps: undefined as never },
      emptyRoute,
      5000,
    );
    expect(session.phys.samples).toEqual([]);
    expect(session.pauses).toEqual([]);
    expect(session.laps).toEqual([]);
  });

  it('does not trigger ERG relief on brief dips, clears on SIM switch, and ignores simulator mode', () => {
    const session = new RideSession(BUILT_IN_ROUTES[0], 0);
    session.start(0);

    // Brief 1.5s dip < 2.5s threshold
    const lowCad = makeInput({
      controlMode: 'ERG',
      ergTargetWatts: 240,
      telemetry: { ...baseTelemetry, powerW: 200, cadenceRpm: 40 },
    });
    session.tick(1.5, lowCad, 1500);
    expect(session.ergReliefActive).toBe(false);

    // Trigger relief, then switch to SIM -> must immediately clear
    session.tick(1.5, lowCad, 3000);
    expect(session.ergReliefActive).toBe(true);
    session.tick(0.5, makeInput({ controlMode: 'SIM' }), 3500);
    expect(session.ergReliefActive).toBe(false);
    expect(session.ergReliefTargetWatts).toBeNull();

    // Simulator mode must never auto-pause even at 0W/0rpm
    session.tick(
      5.0,
      makeInput({
        settings: { ...makeInput().settings, autoPauseEnabled: true },
        telemetry: { ...baseTelemetry, simModeActive: true, powerW: 0, cadenceRpm: 0 },
        simPowerW: 0,
        simCadenceRpm: 0,
      }),
      9000,
    );
    expect(session.state).toBe('active');
  });
});
