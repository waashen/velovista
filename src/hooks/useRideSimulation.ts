import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ControlMode,
  RideSummary,
  RiderLoadout,
  RiderSettings,
  RouteDefinition,
  SegmentBestRecord,
  TrainerTelemetry,
  WorkoutDefinition,
} from '../types/ride';
import type { RideToast } from '../types/ui';
import { clamp } from '../utils/math';
import {
  RideSession,
  computeGhostGapMeters,
  type PhysicsAccumulator,
  type RideHudSnapshot,
  type RideSessionCheckpoint,
} from '../core/session/RideSession';
import { createTickClock } from '../core/session/tickClock';
import {
  clearActiveDraft,
  loadActiveDraft,
  saveActiveDraft,
} from '../core/storage/rideDb';
import { resolveRouteDistance } from '../services/routeEngine';

export type { PhysicsAccumulator, RideHudSnapshot };

export interface UseRideSimulationOptions {
  activeRoute: RouteDefinition;
  settings: RiderSettings;
  loadout: RiderLoadout;
  telemetry: TrainerTelemetry;
  controlMode: ControlMode;
  ergTargetWatts: number;
  activeWorkout: WorkoutDefinition | null;
  workoutBiasPct: number;
  segmentBests: SegmentBestRecord;
  onRecordSegmentBest: (segmentId: string, timeSec: number) => void;
  onErgTargetChange: (watts: number) => void;
  onWorkoutElapsedChange: (elapsedSec: number) => void;
  onWorkoutComplete: () => void;
  onNotify: (title: string, subtitle: string, type?: RideToast['type']) => void;
  flythroughActive?: boolean;
  flythroughSpeedMultiplier?: number;
}

export function useRideSimulation({
  activeRoute,
  settings,
  loadout,
  telemetry,
  controlMode,
  ergTargetWatts,
  activeWorkout,
  workoutBiasPct,
  segmentBests,
  onRecordSegmentBest,
  onErgTargetChange,
  onWorkoutElapsedChange,
  onWorkoutComplete,
  onNotify,
  flythroughActive = false,
  flythroughSpeedMultiplier = 1,
}: UseRideSimulationOptions) {
  const sessionRef = useRef<RideSession | null>(null);
  if (!sessionRef.current) {
    sessionRef.current = new RideSession(activeRoute);
  }
  const physRef = useRef<PhysicsAccumulator>(sessionRef.current.phys);

  const [rideStarted, setRideStarted] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(true);
  const [autoPaused, setAutoPaused] = useState<boolean>(false);
  const [ergReliefActive, setErgReliefActive] = useState<boolean>(false);
  const [ergReliefTargetWatts, setErgReliefTargetWatts] = useState<number | null>(null);
  const [recoverableDraft, setRecoverableDraft] = useState<RideSessionCheckpoint | null>(null);
  const [simPowerW, setSimPowerW] = useState<number>(165);
  const [simCadenceRpm, setSimCadenceRpm] = useState<number>(88);
  const [sprintBoostUntilMs, setSprintBoostUntilMs] = useState<number>(0);
  const [, setBoostTick] = useState<number>(0);
  const [ghostEnabled, setGhostEnabled] = useState<boolean>(true);
  const [ghostWatts, setGhostWatts] = useState<number>(175);

  const [hud, setHud] = useState<RideHudSnapshot>(() =>
    sessionRef.current!.buildHudSnapshot(activeRoute),
  );

  const lastCheckpointAtRef = useRef<number>(0);

  const liveInputsRef = useRef({
    rideStarted,
    isPaused,
    controlMode,
    ergTargetWatts,
    activeWorkout,
    workoutBiasPct,
    settings,
    loadout,
    activeRoute,
    telemetry,
    simPowerW,
    simCadenceRpm,
    sprintBoostUntilMs,
    ghostEnabled,
    ghostWatts,
    segmentBests,
    onRecordSegmentBest,
    onErgTargetChange,
    onWorkoutElapsedChange,
    onWorkoutComplete,
    onNotify,
    flythroughActive,
    flythroughSpeedMultiplier,
  });

  liveInputsRef.current = {
    rideStarted,
    isPaused,
    controlMode,
    ergTargetWatts,
    activeWorkout,
    workoutBiasPct,
    settings,
    loadout,
    activeRoute,
    telemetry,
    simPowerW,
    simCadenceRpm,
    sprintBoostUntilMs,
    ghostEnabled,
    ghostWatts,
    segmentBests,
    onRecordSegmentBest,
    onErgTargetChange,
    onWorkoutElapsedChange,
    onWorkoutComplete,
    onNotify,
    flythroughActive,
    flythroughSpeedMultiplier,
  };

  // Load any crash-recovery draft from IndexedDB on startup
  useEffect(() => {
    let active = true;
    void loadActiveDraft().then((draft) => {
      if (!active || !draft) return;
      if (draft.phys.elapsedSec >= 10 && draft.state !== 'finished') {
        setRecoverableDraft(draft);
      } else {
        void clearActiveDraft();
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Warn user before closing tab mid-ride
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const s = sessionRef.current;
      if (liveInputsRef.current.flythroughActive && (!s || s.phys.elapsedSec < 5)) {
        return;
      }
      if (s && s.rideStarted && s.state !== 'finished' && s.phys.elapsedSec >= 5) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Ensure displayedPowerW/displayedCadence update when sprint boost expires while paused.
  useEffect(() => {
    const remainingMs = sprintBoostUntilMs - Date.now();
    if (remainingMs <= 0) return;
    const timer = setTimeout(() => {
      setBoostTick((n) => n + 1);
    }, remainingMs + 20);
    return () => clearTimeout(timer);
  }, [sprintBoostUntilMs]);

  // Main 10Hz ride physics & gamification loop driven by background-safe Worker clock
  useEffect(() => {
    const stopClock = createTickClock(100, (dtSec) => {
      const inp = liveInputsRef.current;
      const session = sessionRef.current;
      if (!session) return;

      const boostActive = Date.now() < inp.sprintBoostUntilMs;
      const nowMs = Date.now();
      const prevPaused = session.isPaused;
      const prevAutoPaused = session.autoPaused;
      const prevRelief = session.ergReliefActive;
      const prevReliefTarget = session.ergReliefTargetWatts;

      const { hud: nextHud, events } = session.tick(
        dtSec,
        {
          route: inp.activeRoute,
          settings: inp.settings,
          loadout: inp.loadout,
          telemetry: inp.telemetry,
          controlMode: inp.controlMode,
          ergTargetWatts: inp.ergTargetWatts,
          activeWorkout: inp.activeWorkout,
          workoutBiasPct: inp.workoutBiasPct,
          simPowerW: inp.simPowerW,
          simCadenceRpm: inp.simCadenceRpm,
          sprintBoostActive: boostActive,
          ghostEnabled: inp.ghostEnabled,
          ghostWatts: inp.ghostWatts,
          segmentBests: inp.segmentBests,
          flythroughActive: inp.flythroughActive,
          flythroughSpeedMultiplier: inp.flythroughSpeedMultiplier,
        },
        nowMs,
      );

      for (const ev of events) {
        if (ev.type === 'erg_target') {
          inp.onErgTargetChange(ev.watts);
        } else if (ev.type === 'workout_elapsed') {
          inp.onWorkoutElapsedChange(ev.elapsedSec);
        } else if (ev.type === 'workout_complete') {
          inp.onWorkoutComplete();
        } else if (ev.type === 'segment_best') {
          if (!inp.flythroughActive) {
            inp.onRecordSegmentBest(ev.segmentId, ev.timeSec);
          }
        } else if (ev.type === 'notify') {
          inp.onNotify(ev.title, ev.subtitle, ev.toastType);
        }
      }

      if (session.isPaused !== prevPaused) setIsPaused(session.isPaused);
      if (session.autoPaused !== prevAutoPaused) setAutoPaused(session.autoPaused);
      if (
        session.ergReliefActive !== prevRelief ||
        session.ergReliefTargetWatts !== prevReliefTarget
      ) {
        setErgReliefActive(session.ergReliefActive);
        setErgReliefTargetWatts(session.ergReliefTargetWatts);
      }

      if (nextHud) {
        setHud(nextHud);
      }

      // Periodic crash-recovery checkpoint every 10s while actively riding
      if (
        !inp.flythroughActive &&
        session.state === 'active' &&
        session.phys.elapsedSec >= 5 &&
        nowMs - lastCheckpointAtRef.current >= 10000
      ) {
        lastCheckpointAtRef.current = nowMs;
        void saveActiveDraft(session.exportCheckpoint(inp.activeRoute.id, nowMs));
      }
    });

    return stopClock;
  }, []);

  const ensureRideStarted = useCallback(() => {
    const session = sessionRef.current!;
    if (!session.rideStarted || session.state === 'finished') {
      session.start();
      physRef.current = session.phys;
      setRideStarted(true);
      setIsPaused(false);
      setAutoPaused(false);
    }
  }, []);

  const startOrTogglePause = useCallback(() => {
    const session = sessionRef.current!;
    session.togglePause();
    physRef.current = session.phys;
    setRideStarted(session.rideStarted);
    setIsPaused(session.isPaused);
    setAutoPaused(session.autoPaused);
  }, []);

  const setPausedExplicit = useCallback((paused: boolean | ((p: boolean) => boolean)) => {
    const session = sessionRef.current!;
    const nextPaused = typeof paused === 'function' ? paused(session.isPaused) : paused;
    if (nextPaused) {
      session.pause(Date.now(), false);
    } else if (session.rideStarted) {
      session.resume(Date.now());
    }
    setIsPaused(session.isPaused);
    setAutoPaused(session.autoPaused);
  }, []);

  const triggerSprintBoost = useCallback(() => {
    setSprintBoostUntilMs(Date.now() + 5000);
    liveInputsRef.current.onNotify('SPRINT BOOST!', '+180W for 5 seconds', 'segment');
  }, []);

  const adjustGhostWatts = useCallback((delta: number) => {
    setGhostWatts((w) => clamp(w + delta, 80, 420));
  }, []);

  const toggleGhost = useCallback(() => {
    setGhostEnabled((g) => !g);
  }, []);

  const markManualLap = useCallback(() => {
    const session = sessionRef.current!;
    const lapNum = session.laps.length + 1;
    const lap = session.markLap(`Lap ${lapNum}`, 'manual');
    if (lap) {
      liveInputsRef.current.onNotify(
        `Lap ${lapNum} Marked`,
        `Avg ${lap.avgPowerW}W · ${Math.round(lap.endElapsedSec - lap.startElapsedSec)}s`,
        'info',
      );
    }
  }, []);

  const triggerUTurn = useCallback(() => {
    const session = sessionRef.current!;
    const { hud: nextHud, events } = session.triggerUTurn(liveInputsRef.current.activeRoute);
    setHud(nextHud);
    for (const evt of events) {
      if (evt.type === 'notify') {
        liveInputsRef.current.onNotify(evt.title, evt.subtitle, evt.toastType);
      }
    }
  }, []);

  const resetForRouteChange = useCallback((route: RouteDefinition) => {
    const session = sessionRef.current!;
    session.resetForRouteChange(route);
    physRef.current = session.phys;
    setHud(session.buildHudSnapshot(route));
  }, []);

  const jumpToRouteDistance = useCallback((targetM: number) => {
    const session = sessionRef.current!;
    const nextHud = session.jumpToRouteDistance(liveInputsRef.current.activeRoute, targetM);
    setHud(nextHud);
  }, []);

  const nudgeRouteDistance = useCallback(
    (deltaM: number) => {
      const session = sessionRef.current!;
      const route = liveInputsRef.current.activeRoute;
      const effective = resolveRouteDistance(route, session.phys.routeDistanceM).effectiveDistanceM;
      jumpToRouteDistance(effective + deltaM);
    },
    [jumpToRouteDistance],
  );

  const startFlythrough = useCallback(() => {
    const session = sessionRef.current!;
    if (!session.rideStarted || session.state === 'finished') {
      session.start();
      physRef.current = session.phys;
      setRideStarted(true);
      setIsPaused(false);
      setAutoPaused(false);
    } else if (session.isPaused) {
      session.resume(Date.now());
      setIsPaused(false);
      setAutoPaused(false);
    }
  }, []);

  const finishRide = useCallback((): RideSummary => {
    const session = sessionRef.current!;
    const summary = session.finish(liveInputsRef.current.activeRoute);
    setIsPaused(true);
    setAutoPaused(false);
    setErgReliefActive(false);
    setErgReliefTargetWatts(null);
    setRecoverableDraft(null);
    void clearActiveDraft();
    return summary;
  }, []);

  const discardRide = useCallback((nextRoute?: RouteDefinition) => {
    const session = sessionRef.current!;
    const route = nextRoute ?? liveInputsRef.current.activeRoute;
    session.reset(route, false);
    physRef.current = session.phys;
    liveInputsRef.current.onWorkoutElapsedChange(0);
    setHud(session.buildHudSnapshot(route));
    setRideStarted(false);
    setIsPaused(true);
    setAutoPaused(false);
    setErgReliefActive(false);
    setErgReliefTargetWatts(null);
    setRecoverableDraft(null);
    void clearActiveDraft();
  }, []);

  const stopFlythrough = useCallback(() => {
    const session = sessionRef.current!;
    if (session.phys.elapsedSec < 1) {
      discardRide();
    } else {
      session.pause(Date.now(), false);
      setIsPaused(true);
      setAutoPaused(false);
    }
  }, [discardRide]);

  const resetRide = useCallback(() => {
    const session = sessionRef.current!;
    const route = liveInputsRef.current.activeRoute;
    session.reset(route, true);
    physRef.current = session.phys;
    liveInputsRef.current.onWorkoutElapsedChange(0);
    setHud(session.buildHudSnapshot(route));
    setRideStarted(true);
    setIsPaused(false);
    setAutoPaused(false);
    setErgReliefActive(false);
    setErgReliefTargetWatts(null);
    setRecoverableDraft(null);
    void clearActiveDraft();
  }, []);

  const resumeRecoveredDraft = useCallback(() => {
    if (!recoverableDraft) return;
    const session = sessionRef.current!;
    const route = liveInputsRef.current.activeRoute;
    session.restoreCheckpoint(recoverableDraft, route);
    physRef.current = session.phys;
    setHud(session.buildHudSnapshot(route));
    setRideStarted(true);
    setIsPaused(true);
    setRecoverableDraft(null);
    liveInputsRef.current.onNotify(
      'Ride Recovered',
      'Press Ride to continue where you left off',
      'info',
    );
  }, [recoverableDraft]);

  const dismissRecoveredDraft = useCallback(() => {
    setRecoverableDraft(null);
    void clearActiveDraft();
  }, []);

  // Single-source live display metrics
  const boostActive = Date.now() < sprintBoostUntilMs;
  const displayedPowerW = telemetry.simModeActive
    ? isPaused
      ? controlMode === 'ERG'
        ? ergTargetWatts
        : simPowerW
      : controlMode === 'ERG' && !boostActive
        ? ergTargetWatts
        : simPowerW + (boostActive ? 180 : 0)
    : telemetry.powerW;
  const displayedCadence = telemetry.simModeActive
    ? isPaused
      ? 0
      : simCadenceRpm + (boostActive ? 16 : 0)
    : telemetry.cadenceRpm;

  const ghostGapM = computeGhostGapMeters(activeRoute, hud.routeDistanceM, hud.ghostDistanceM);
  const ghostGapSec = ghostGapM / Math.max(4, hud.speedKmh / 3.6);

  return {
    rideStarted,
    setRideStarted,
    isPaused,
    setIsPaused: setPausedExplicit,
    autoPaused,
    ergReliefActive,
    ergReliefTargetWatts,
    recoverableDraft,
    resumeRecoveredDraft,
    dismissRecoveredDraft,
    simPowerW,
    setSimPowerW,
    simCadenceRpm,
    setSimCadenceRpm,
    sprintBoostUntilMs,
    boostActive,
    ghostEnabled,
    setGhostEnabled,
    toggleGhost,
    ghostWatts,
    setGhostWatts,
    adjustGhostWatts,
    hud,
    physRef,
    displayedPowerW,
    displayedCadence,
    ghostGapM,
    ghostGapSec,
    ensureRideStarted,
    startOrTogglePause,
    triggerSprintBoost,
    triggerUTurn,
    markManualLap,
    finishRide,
    discardRide,
    resetRide,
    resetForRouteChange,
    jumpToRouteDistance,
    nudgeRouteDistance,
    startFlythrough,
    stopFlythrough,
  };
}
