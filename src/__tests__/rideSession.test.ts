import { describe, expect, it } from 'vitest';
import { BUILT_IN_ROUTES, BUILT_IN_WORKOUTS } from '../data/presets';
import { DEFAULT_LOADOUT } from '../data/garageCatalog';
import { RideSession, type RideSessionTickInput } from '../core/session/RideSession';
import { resolveRouteDistance } from '../services/routeEngine';
import {
  clampFlythroughDistanceM,
  computeFlythroughNudgeMeters,
  isLocalhostDevFlythroughAllowed,
} from '../utils/devRouteFlythrough';
import type { RouteDefinition, TrainerTelemetry } from '../types/ride';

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

  it('performs mid-route U-turn while keeping odometer monotonic and inverting grade', () => {
    const openRoute: RouteDefinition = {
      id: 'open-climb-uturn',
      name: 'Open Climb',
      subtitle: 'Point-to-point',
      theme: 'alpine',
      distanceM: 2000,
      elevationGainM: 120,
      maxGradePct: 6,
      points: [
        { distanceM: 0, elevationM: 1000, gradePct: 6, lat: 46.5, lon: 8.3 },
        { distanceM: 1000, elevationM: 1060, gradePct: 6, lat: 46.509, lon: 8.3 },
        { distanceM: 2000, elevationM: 1120, gradePct: 6, lat: 46.518, lon: 8.3 },
      ],
      segments: [{ id: 'seg-1', name: 'Climb KOM', type: 'kom', startM: 200, endM: 1200 }],
    };

    const session = new RideSession(openRoute, 0);
    session.start(0);
    // Advance into the climb segment (~400 m)
    session.phys.distanceM = 400;
    session.phys.routeDistanceM = 400;
    session.phys.smoothedGradePct = 6;
    session.phys.activeSegId = 'seg-1';
    session.phys.activeSegStartSec = 10;

    const beforeOdo = session.phys.distanceM;
    const beforeEff = resolveRouteDistance(openRoute, session.phys.routeDistanceM).effectiveDistanceM;

    const { hud: turnHud, events: turnEvents } = session.triggerUTurn(openRoute);
    const afterTurn = resolveRouteDistance(openRoute, session.phys.routeDistanceM);
    expect(afterTurn.reversing).toBe(true);
    expect(afterTurn.effectiveDistanceM).toBeCloseTo(beforeEff, 4);
    expect(turnHud.uTurnCount).toBe(1);
    expect(turnHud.gradePct).toBeLessThan(0);
    expect(turnHud.smoothedGradePct).toBeCloseTo(-6, 4);
    expect(session.phys.activeSegId).toBeNull();
    expect(turnEvents.some((e) => e.type === 'notify' && e.title === 'U-Turn!')).toBe(true);

    // Pedal forward after U-turn: odometer strictly increases while route position moves back toward 0
    const res = session.tick(1.0, makeInput({ route: openRoute }), 1000);
    expect(res.hud!.distanceM).toBeGreaterThan(beforeOdo);
    const afterTick = resolveRouteDistance(openRoute, session.phys.routeDistanceM);
    expect(afterTick.reversing).toBe(true);
    expect(afterTick.effectiveDistanceM).toBeLessThan(beforeEff);

    // Second U-turn flips back to outbound direction
    const { hud: turnHud2 } = session.triggerUTurn(openRoute);
    const afterTurn2 = resolveRouteDistance(openRoute, session.phys.routeDistanceM);
    expect(afterTurn2.reversing).toBe(false);
    expect(turnHud2.uTurnCount).toBe(2);
    expect(turnHud2.gradePct).toBeGreaterThan(0);

    // Checkpoint restore preserves routeDistanceM & uTurnCount, and backfills older checkpoints
    const cp = session.exportCheckpoint(openRoute.id, 2000);
    const restored = new RideSession(openRoute, 2000);
    restored.restoreCheckpoint(cp, openRoute, 2000);
    expect(restored.phys.routeDistanceM).toBeCloseTo(session.phys.routeDistanceM, 4);
    expect(restored.phys.uTurnCount).toBe(2);

    const legacyCp = {
      ...cp,
      phys: { ...cp.phys } as Partial<typeof cp.phys>,
    };
    delete legacyCp.phys.routeDistanceM;
    delete legacyCp.phys.uTurnCount;
    const restoredLegacy = new RideSession(openRoute, 2000);
    restoredLegacy.restoreCheckpoint(legacyCp as typeof cp, openRoute, 2000);
    expect(restoredLegacy.phys.routeDistanceM).toBeCloseTo(legacyCp.phys.distanceM!, 4);
    expect(restoredLegacy.phys.uTurnCount).toBe(0);
  });

  it('activates and scores segments only in the forward outbound direction', () => {
    const openRoute: RouteDefinition = {
      id: 'open-kom-direction',
      name: 'Open KOM Direction Test',
      subtitle: 'Point-to-point',
      theme: 'alpine',
      distanceM: 2000,
      elevationGainM: 160,
      maxGradePct: 8,
      points: [
        { distanceM: 0, elevationM: 1000, gradePct: 8, lat: 46.5, lon: 8.3 },
        { distanceM: 1000, elevationM: 1080, gradePct: 8, lat: 46.509, lon: 8.3 },
        { distanceM: 2000, elevationM: 1160, gradePct: 8, lat: 46.518, lon: 8.3 },
      ],
      segments: [
        {
          id: 'dir-kom',
          name: 'Test Climb KOM',
          type: 'kom',
          climbCategory: 'cat3',
          startM: 400,
          endM: 440,
        },
      ],
    };

    const session = new RideSession(openRoute, 0);
    session.start(0);
    const segBests: Record<string, number> = {};
    const emittedBests: Array<{ segmentId: string; timeSec: number }> = [];

    // Outbound pass through [400, 440]
    session.phys.distanceM = 398;
    session.phys.routeDistanceM = 398;
    session.phys.speedMps = 8;

    let enteredOutbound = false;
    for (let i = 1; i <= 40; i++) {
      const { hud, events } = session.tick(
        0.5,
        makeInput({
          route: openRoute,
          telemetry: { ...baseTelemetry, powerW: 320 },
          segmentBests: segBests,
        }),
        i * 500,
      );
      if (hud?.activeSegment?.id === 'dir-kom') {
        enteredOutbound = true;
      }
      for (const ev of events) {
        if (ev.type === 'segment_best') {
          emittedBests.push({ segmentId: ev.segmentId, timeSec: ev.timeSec });
          segBests[ev.segmentId] = ev.timeSec;
        }
      }
    }

    expect(enteredOutbound).toBe(true);
    expect(session.phys.segmentsCompleted).toBe(1);
    expect(session.laps.filter((l) => l.trigger === 'segment')).toHaveLength(1);
    expect(emittedBests).toHaveLength(1);
    expect(emittedBests[0].segmentId).toBe('dir-kom');

    // Return leg downhill across the exact same [400, 440] stretch (reversing = true)
    session.phys.routeDistanceM = openRoute.distanceM + (openRoute.distanceM - 460);
    session.phys.speedMps = 15;
    let activatedReverse = false;
    let reverseBests = 0;
    for (let i = 1; i <= 30; i++) {
      const { hud, events } = session.tick(
        0.5,
        makeInput({
          route: openRoute,
          telemetry: { ...baseTelemetry, powerW: 0, cadenceRpm: 0 },
          segmentBests: segBests,
        }),
        30000 + i * 500,
      );
      if (hud?.activeSegment !== null) {
        activatedReverse = true;
      }
      reverseBests += events.filter((e) => e.type === 'segment_best').length;
    }

    expect(activatedReverse).toBe(false);
    expect(reverseBests).toBe(0);
    expect(session.phys.segmentsCompleted).toBe(1);
    expect(session.laps.filter((l) => l.trigger === 'segment')).toHaveLength(1);
  });

  it('gates localhost-only dev flythrough strictly and suppresses all recording and PB writes', () => {
    const route = BUILT_IN_ROUTES[0];
    expect(isLocalhostDevFlythroughAllowed(false, 'localhost')).toBe(false);
    expect(isLocalhostDevFlythroughAllowed(false, '127.0.0.1')).toBe(false);
    expect(isLocalhostDevFlythroughAllowed(true, 'velotorq.com')).toBe(false);
    expect(isLocalhostDevFlythroughAllowed(true, '192.168.1.25')).toBe(false);
    expect(isLocalhostDevFlythroughAllowed(true, 'localhost')).toBe(true);
    expect(isLocalhostDevFlythroughAllowed(true, '127.0.0.1')).toBe(true);
    expect(isLocalhostDevFlythroughAllowed(true, '[::1]')).toBe(true);

    expect(clampFlythroughDistanceM(route, -50)).toBe(0);
    expect(clampFlythroughDistanceM(route, Number.NaN)).toBe(0);
    expect(clampFlythroughDistanceM(route, route.distanceM + 500)).toBe(route.distanceM);
    expect(clampFlythroughDistanceM(route, 1234)).toBe(1234);
    expect(computeFlythroughNudgeMeters(false)).toBe(100);
    expect(computeFlythroughNudgeMeters(true)).toBe(500);

    // Pick a real built-in Grimsel Pass segment so flying straight through proves PB suppression
    const seg = route.segments[0];
    expect(seg).toBeDefined();

    const session = new RideSession(route, 0);
    session.start(0);
    const jumpedHud = session.jumpToRouteDistance(route, Math.max(0, seg.startM - 120));
    expect(jumpedHud.routeDistanceM).toBeCloseTo(Math.max(0, seg.startM - 120), 4);
    expect(session.phys.samples).toHaveLength(0);
    expect(session.phys.distanceM).toBe(0);
    expect(session.phys.elapsedSec).toBe(0);

    const startDist = session.phys.routeDistanceM;
    let sawSegPreview = false;
    let emittedBest = 0;
    let lastFlyHud = jumpedHud;

    // Fly at 15x with 0W / 0 RPM telemetry straight across the entire segment
    const steps = 25;
    for (let i = 1; i <= steps; i++) {
      const { hud, events } = session.tick(
        0.5,
        makeInput({
          route,
          telemetry: { ...baseTelemetry, powerW: 0, cadenceRpm: 0, heartRateBpm: null },
          flythroughActive: true,
          flythroughSpeedMultiplier: 15,
        }),
        i * 500,
      );
      if (hud) {
        lastFlyHud = hud;
        if (hud.activeSegment?.id === seg.id) {
          sawSegPreview = true;
          expect(hud.activeSegmentElapsedSec).toBe(0);
        }
      }
      emittedBest += events.filter((e) => e.type === 'segment_best').length;
    }

    expect(lastFlyHud.routeDistanceM - startDist).toBeGreaterThan(seg.endM - seg.startM + 100);
    expect(lastFlyHud.speedKmh).toBeGreaterThan(session.phys.speedMps * 3.6 * 10);
    expect(session.phys.speedMps * 3.6).toBeLessThan(60); // realistic 1x speed kept for safe exit
    expect(sawSegPreview).toBe(true);
    expect(emittedBest).toBe(0);
    expect(session.phys.segmentsCompleted).toBe(0);
    expect(session.phys.samples).toHaveLength(0);
    expect(session.phys.distanceM).toBe(0);
    expect(session.phys.elapsedSec).toBe(0);
    expect(session.phys.elevGainM).toBe(0);
    expect(session.phys.kj).toBe(0);
    expect(session.phys.rideXp).toBe(0);
    expect(session.laps).toHaveLength(0);

    // Confirm 30x advances significantly farther than 5x over identical dt
    const s5 = new RideSession(route, 0);
    const s30 = new RideSession(route, 0);
    s5.start(0);
    s30.start(0);
    s5.phys.speedMps = 8;
    s30.phys.speedMps = 8;
    s5.tick(
      1.0,
      makeInput({
        route,
        telemetry: { ...baseTelemetry, powerW: 0, cadenceRpm: 0 },
        flythroughActive: true,
        flythroughSpeedMultiplier: 5,
      }),
      1000,
    );
    s30.tick(
      1.0,
      makeInput({
        route,
        telemetry: { ...baseTelemetry, powerW: 0, cadenceRpm: 0 },
        flythroughActive: true,
        flythroughSpeedMultiplier: 30,
      }),
      1000,
    );
    expect(s30.phys.routeDistanceM).toBeGreaterThan(s5.phys.routeDistanceM * 4);
  });
});
