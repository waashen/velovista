import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ControlMode,
  RideSample,
  RideSummary,
  RiderSettings,
  RouteDefinition,
  RouteSegment,
  SegmentBestRecord,
  TrainerTelemetry,
  WorkoutDefinition,
} from '../types/ride';
import type { RideToast } from '../types/ui';
import { clamp } from '../utils/math';
import { computeReferenceSpeedKmh, stepBikePhysics } from '../services/physicsEngine';
import { resolveRouteDistance, sampleRouteAtDistance } from '../services/routeEngine';
import { computeTargetPlaybackRate } from '../services/videoSync';
import { computeWorkoutTargetWatts, getWorkoutStepAt } from '../services/workoutEngine';

export interface RideHudSnapshot {
  elapsedSec: number;
  distanceM: number;
  elevationM: number;
  gradePct: number;
  speedKmh: number;
  playbackRate: number;
  ghostDistanceM: number;
  ghostSpeedKmh: number;
  isDrafting: boolean;
  flowCharge: number;
  flowMultiplier: number;
  rideXp: number;
  activeSegment: RouteSegment | null;
  activeSegmentRemainingM: number;
  activeSegmentElapsedSec: number;
}

export interface PhysicsAccumulator {
  speedMps: number;
  ghostSpeedMps: number;
  distanceM: number;
  ghostDistanceM: number;
  elapsedSec: number;
  workoutElapsedSec: number;
  flowCharge: number;
  flowMultiplier: number;
  rideXp: number;
  lastSampleAtSec: number;
  startedAtIso: string;
  samples: RideSample[];
  maxPowerW: number;
  elevGainM: number;
  lastEleM: number;
  segmentsCompleted: number;
  activeSegId: string | null;
  activeSegStartSec: number;
  activeSegReversing: boolean;
  lastPlaybackPaused: boolean;
  accumPower: number;
  accumSpeed: number;
  accumCad: number;
  accumHr: number;
  hrCount: number;
  sampleTicks: number;
  kj: number;
}

export interface UseRideSimulationOptions {
  activeRoute: RouteDefinition;
  settings: RiderSettings;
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
}

function createInitialPhysics(route: RouteDefinition): PhysicsAccumulator {
  return {
    speedMps: 0,
    ghostSpeedMps: 0,
    distanceM: 0,
    ghostDistanceM: 12,
    elapsedSec: 0,
    workoutElapsedSec: 0,
    flowCharge: 0,
    flowMultiplier: 1,
    rideXp: 0,
    lastSampleAtSec: -1,
    startedAtIso: new Date().toISOString(),
    samples: [],
    maxPowerW: 0,
    elevGainM: 0,
    lastEleM: route.points[0]?.elevationM ?? 0,
    segmentsCompleted: 0,
    activeSegId: null,
    activeSegStartSec: 0,
    activeSegReversing: false,
    lastPlaybackPaused: true,
    accumPower: 0,
    accumSpeed: 0,
    accumCad: 0,
    accumHr: 0,
    hrCount: 0,
    sampleTicks: 0,
    kj: 0,
  };
}

function computeGhostGapMeters(
  route: RouteDefinition,
  riderDistM: number,
  ghostDistM: number,
): number {
  const routeLen = Math.max(1, route.distanceM);
  const riderResolved = resolveRouteDistance(route, riderDistM);
  const ghostResolved = resolveRouteDistance(route, ghostDistM);

  if (!riderResolved.isClosedLoop) {
    const delta = ghostResolved.effectiveDistanceM - riderResolved.effectiveDistanceM;
    return riderResolved.reversing ? -delta : delta;
  }

  let gap = ghostResolved.effectiveDistanceM - riderResolved.effectiveDistanceM;
  if (gap < -routeLen / 2) gap += routeLen;
  if (gap > routeLen / 2) gap -= routeLen;
  return gap;
}

export function useRideSimulation({
  activeRoute,
  settings,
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
}: UseRideSimulationOptions) {
  const [rideStarted, setRideStarted] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(true);
  const [simPowerW, setSimPowerW] = useState<number>(165);
  const [simCadenceRpm, setSimCadenceRpm] = useState<number>(88);
  const [sprintBoostUntilMs, setSprintBoostUntilMs] = useState<number>(0);
  const [, setBoostTick] = useState<number>(0);
  const [ghostEnabled, setGhostEnabled] = useState<boolean>(true);
  const [ghostWatts, setGhostWatts] = useState<number>(175);

  const [hud, setHud] = useState<RideHudSnapshot>(() => ({
    elapsedSec: 0,
    distanceM: 0,
    elevationM: activeRoute.points[0]?.elevationM ?? 0,
    gradePct: activeRoute.points[0]?.gradePct ?? 0,
    speedKmh: 0,
    playbackRate: 0,
    ghostDistanceM: 12,
    ghostSpeedKmh: 0,
    isDrafting: false,
    flowCharge: 0,
    flowMultiplier: 1,
    rideXp: 0,
    activeSegment: null,
    activeSegmentRemainingM: 0,
    activeSegmentElapsedSec: 0,
  }));

  const physRef = useRef<PhysicsAccumulator>(createInitialPhysics(activeRoute));

  const liveInputsRef = useRef({
    rideStarted,
    isPaused,
    controlMode,
    ergTargetWatts,
    activeWorkout,
    workoutBiasPct,
    settings,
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
  });

  liveInputsRef.current = {
    rideStarted,
    isPaused,
    controlMode,
    ergTargetWatts,
    activeWorkout,
    workoutBiasPct,
    settings,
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
  };

  // Ensure displayedPowerW/displayedCadence update when sprint boost expires while paused.
  useEffect(() => {
    const remainingMs = sprintBoostUntilMs - Date.now();
    if (remainingMs <= 0) return;
    const timer = setTimeout(() => {
      setBoostTick((n) => n + 1);
    }, remainingMs + 20);
    return () => clearTimeout(timer);
  }, [sprintBoostUntilMs]);

  // Main 10Hz ride physics & gamification loop
  useEffect(() => {
    let lastMs = performance.now();
    const timer = setInterval(() => {
      const nowMs = performance.now();
      const dt = Math.min(0.25, (nowMs - lastMs) / 1000);
      lastMs = nowMs;

      const inp = liveInputsRef.current;
      const p = physRef.current;

      if (inp.isPaused) {
        return;
      }

      const boostActive = Date.now() < inp.sprintBoostUntilMs;
      const livePowerW = inp.telemetry.simModeActive
        ? inp.controlMode === 'ERG' && !boostActive
          ? inp.ergTargetWatts
          : Math.max(0, inp.simPowerW + (boostActive ? 180 : 0))
        : inp.telemetry.powerW;
      const liveCadenceRpm = inp.telemetry.simModeActive
        ? inp.simCadenceRpm + (boostActive ? 16 : 0)
        : inp.telemetry.cadenceRpm;

      // Advance workout block if active in ERG mode
      if (inp.activeWorkout && inp.controlMode === 'ERG') {
        p.workoutElapsedSec += dt;
        const step = getWorkoutStepAt(inp.activeWorkout, p.workoutElapsedSec);
        if (!step.isComplete) {
          const nextTarget = computeWorkoutTargetWatts(
            inp.settings.ftpWatts,
            step.block.ftpFactor,
            inp.workoutBiasPct,
          );
          if (Math.abs(nextTarget - inp.ergTargetWatts) >= 1) {
            inp.onErgTargetChange(nextTarget);
          }
          inp.onWorkoutElapsedChange(p.workoutElapsedSec);
        } else {
          inp.onWorkoutComplete();
          inp.onNotify('Workout Complete!', inp.activeWorkout.name, 'pb');
        }
      }

      // Sample route at current distance (handles open GPX out-and-back reversal)
      const here = sampleRouteAtDistance(inp.activeRoute, p.distanceM);

      // Compute ghost gap for drafting slipstream
      const riderResolved = resolveRouteDistance(inp.activeRoute, p.distanceM);
      const ghostResolved = resolveRouteDistance(inp.activeRoute, p.ghostDistanceM);
      const sameDirection =
        riderResolved.isClosedLoop || riderResolved.reversing === ghostResolved.reversing;
      const ghostGapM = computeGhostGapMeters(inp.activeRoute, p.distanceM, p.ghostDistanceM);
      const isDrafting =
        inp.ghostEnabled && sameDirection && ghostGapM > 1.5 && ghostGapM < 9 && p.speedMps > 3;

      // Advance rider physics
      const nextRider = stepBikePhysics(
        { speedMps: p.speedMps },
        {
          powerW: livePowerW,
          cadenceRpm: liveCadenceRpm,
          gradePct: here.gradePct,
          riderWeightKg: inp.settings.riderWeightKg,
          bikeWeightKg: inp.settings.bikeWeightKg,
          draftingBonus: isDrafting,
        },
        dt,
      );
      p.speedMps = nextRider.speedMps;
      p.distanceM += p.speedMps * dt;
      p.elapsedSec += dt;

      // Advance ghost pacer physics
      const ghostHere = sampleRouteAtDistance(inp.activeRoute, p.ghostDistanceM);
      const nextGhost = stepBikePhysics(
        { speedMps: p.ghostSpeedMps },
        {
          powerW: inp.ghostWatts,
          cadenceRpm: 88,
          gradePct: ghostHere.gradePct,
          riderWeightKg: inp.settings.riderWeightKg,
          bikeWeightKg: inp.settings.bikeWeightKg,
        },
        dt,
      );
      p.ghostSpeedMps = nextGhost.speedMps;
      p.ghostDistanceM += p.ghostSpeedMps * dt;

      // Track elevation gain & ride stats
      if (here.elevationM > p.lastEleM) {
        p.elevGainM += here.elevationM - p.lastEleM;
      }
      p.lastEleM = here.elevationM;
      p.kj += (livePowerW * dt) / 1000;
      if (livePowerW > p.maxPowerW) p.maxPowerW = livePowerW;
      p.accumPower += livePowerW;
      p.accumSpeed += nextRider.speedKmh;
      p.accumCad += liveCadenceRpm;
      if (inp.telemetry.heartRateBpm) {
        p.accumHr += inp.telemetry.heartRateBpm;
        p.hrCount += 1;
      }
      p.sampleTicks += 1;

      // Flow Streak XP calculation
      const inErgWindow =
        inp.controlMode === 'ERG' &&
        Math.abs(livePowerW - inp.ergTargetWatts) <= Math.max(8, inp.ergTargetWatts * 0.08);
      const inSmoothCadence = liveCadenceRpm >= 80 && liveCadenceRpm <= 100 && livePowerW >= 40;
      if (inErgWindow || inSmoothCadence) {
        p.flowCharge = Math.min(1, p.flowCharge + dt * 0.11);
        if (p.flowCharge >= 1 && p.flowMultiplier < 5) {
          p.flowMultiplier += 1;
          p.flowCharge = 0.25;
        }
      } else {
        p.flowCharge = Math.max(0, p.flowCharge - dt * 0.08);
        if (p.flowCharge === 0 && p.flowMultiplier > 1) {
          p.flowMultiplier -= 1;
          p.flowCharge = 0.5;
        }
      }
      p.rideXp += (livePowerW * 0.015 + (isDrafting ? 0.5 : 0)) * p.flowMultiplier * dt;

      // Active Sprint / KOM Segment tracking (out-and-back aware)
      const newResolved = resolveRouteDistance(inp.activeRoute, p.distanceM);
      const newEffective = newResolved.effectiveDistanceM;
      const inSeg =
        inp.activeRoute.segments.find(
          (s) => newEffective >= s.startM && newEffective <= s.endM,
        ) ?? null;

      if (inSeg && p.activeSegId !== inSeg.id) {
        p.activeSegId = inSeg.id;
        p.activeSegStartSec = p.elapsedSec;
        p.activeSegReversing = newResolved.reversing;
      } else if (!inSeg && p.activeSegId !== null) {
        const finished = inp.activeRoute.segments.find((s) => s.id === p.activeSegId);
        const exitedPastEnd =
          finished &&
          (p.activeSegReversing
            ? newEffective < finished.startM && finished.startM - newEffective < 250
            : newEffective > finished.endM && newEffective - finished.endM < 250);
        if (finished && exitedPastEnd) {
          const segTime = p.elapsedSec - p.activeSegStartSec;
          p.segmentsCompleted += 1;
          p.rideXp += 150;
          const prevBest = inp.segmentBests[finished.id];
          if (!prevBest || segTime < prevBest) {
            inp.onRecordSegmentBest(finished.id, segTime);
            inp.onNotify(`NEW PR — ${finished.name}!`, `${segTime.toFixed(1)}s (+150 XP)`, 'pb');
          } else {
            inp.onNotify(
              `Finished ${finished.name}`,
              `${segTime.toFixed(1)}s · PB ${prevBest.toFixed(1)}s`,
              'segment',
            );
          }
        }
        p.activeSegId = null;
      }

      // Video playbackRate sync with pause hysteresis
      const refSpeedKmh = computeReferenceSpeedKmh(
        here.gradePct,
        inp.settings.baseVideoWatts,
        inp.settings.riderWeightKg,
        inp.settings.bikeWeightKg,
      );
      const playbackRate = computeTargetPlaybackRate(
        nextRider.speedKmh,
        refSpeedKmh,
        p.lastPlaybackPaused,
        Boolean(inp.settings.unlinkVideoSpeedFromPower),
      );
      p.lastPlaybackPaused = playbackRate === 0;

      // Record 1Hz sample for .TCX / .FIT export
      if (p.elapsedSec - p.lastSampleAtSec >= 1) {
        p.lastSampleAtSec = p.elapsedSec;
        p.samples.push({
          timestampMs: Date.now(),
          elapsedSec: p.elapsedSec,
          distanceM: p.distanceM,
          elevationM: here.elevationM,
          speedKmh: nextRider.speedKmh,
          powerW: livePowerW,
          cadenceRpm: liveCadenceRpm,
          heartRateBpm: inp.telemetry.heartRateBpm,
          lat: here.lat,
          lon: here.lon,
        });
        if (p.samples.length > 7200) p.samples.shift();
      }

      setHud({
        elapsedSec: p.elapsedSec,
        distanceM: p.distanceM,
        elevationM: here.elevationM,
        gradePct: here.gradePct,
        speedKmh: nextRider.speedKmh,
        playbackRate,
        ghostDistanceM: p.ghostDistanceM,
        ghostSpeedKmh: nextGhost.speedKmh,
        isDrafting,
        flowCharge: p.flowCharge,
        flowMultiplier: p.flowMultiplier,
        rideXp: p.rideXp,
        activeSegment: inSeg,
        activeSegmentRemainingM: inSeg
          ? newResolved.reversing
            ? Math.max(0, newEffective - inSeg.startM)
            : Math.max(0, inSeg.endM - newEffective)
          : 0,
        activeSegmentElapsedSec: inSeg ? p.elapsedSec - p.activeSegStartSec : 0,
      });
    }, 100);

    return () => clearInterval(timer);
  }, []);

  const ensureRideStarted = useCallback(() => {
    if (!liveInputsRef.current.rideStarted) {
      physRef.current.startedAtIso = new Date().toISOString();
      setRideStarted(true);
      setIsPaused(false);
    }
  }, []);

  const startOrTogglePause = useCallback(() => {
    if (!liveInputsRef.current.rideStarted) {
      physRef.current.startedAtIso = new Date().toISOString();
      setRideStarted(true);
      setIsPaused(false);
    } else {
      setIsPaused((prev) => !prev);
    }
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

  const resetForRouteChange = useCallback((route: RouteDefinition) => {
    const startEle = route.points[0]?.elevationM ?? 0;
    const startGrade = route.points[0]?.gradePct ?? 0;

    if (!liveInputsRef.current.rideStarted) {
      physRef.current = createInitialPhysics(route);
      setHud({
        elapsedSec: 0,
        distanceM: 0,
        elevationM: startEle,
        gradePct: startGrade,
        speedKmh: 0,
        playbackRate: 0,
        ghostDistanceM: 12,
        ghostSpeedKmh: 0,
        isDrafting: false,
        flowCharge: 0,
        flowMultiplier: 1,
        rideXp: 0,
        activeSegment: null,
        activeSegmentRemainingM: 0,
        activeSegmentElapsedSec: 0,
      });
      return;
    }

    physRef.current.distanceM = 0;
    physRef.current.ghostDistanceM = 12;
    physRef.current.lastEleM = startEle;
    physRef.current.activeSegId = null;
    physRef.current.activeSegStartSec = 0;
    physRef.current.activeSegReversing = false;
    setHud((prev) => ({
      ...prev,
      distanceM: 0,
      ghostDistanceM: 12,
      ghostSpeedKmh: 0,
      elevationM: startEle,
      gradePct: startGrade,
      isDrafting: false,
      activeSegment: null,
      activeSegmentRemainingM: 0,
      activeSegmentElapsedSec: 0,
    }));
  }, []);

  const finishRide = useCallback((): RideSummary => {
    setIsPaused(true);
    const p = physRef.current;
    const route = liveInputsRef.current.activeRoute;
    const ticks = Math.max(1, p.sampleTicks);
    return {
      id: `ride-${Date.now()}`,
      routeId: route.id,
      routeName: route.name,
      startedAtIso: p.startedAtIso,
      endedAtIso: new Date().toISOString(),
      durationSec: p.elapsedSec,
      distanceM: p.distanceM,
      elevationGainM: Math.round(p.elevGainM),
      avgPowerW: Math.round(p.accumPower / ticks),
      maxPowerW: Math.round(p.maxPowerW),
      avgSpeedKmh: Math.round((p.accumSpeed / ticks) * 10) / 10,
      avgCadenceRpm: Math.round(p.accumCad / ticks),
      avgHeartRateBpm: p.hrCount > 0 ? Math.round(p.accumHr / p.hrCount) : null,
      kilojoules: Math.round(p.kj * 10) / 10,
      xpEarned: Math.round(p.rideXp),
      segmentsCompleted: p.segmentsCompleted,
      samples: [...p.samples],
    };
  }, []);

  const resetRide = useCallback(() => {
    const route = liveInputsRef.current.activeRoute;
    physRef.current = createInitialPhysics(route);
    liveInputsRef.current.onWorkoutElapsedChange(0);
    setHud({
      elapsedSec: 0,
      distanceM: 0,
      elevationM: route.points[0]?.elevationM ?? 0,
      gradePct: route.points[0]?.gradePct ?? 0,
      speedKmh: 0,
      playbackRate: 0,
      ghostDistanceM: 12,
      ghostSpeedKmh: 0,
      isDrafting: false,
      flowCharge: 0,
      flowMultiplier: 1,
      rideXp: 0,
      activeSegment: null,
      activeSegmentRemainingM: 0,
      activeSegmentElapsedSec: 0,
    });
    setRideStarted(true);
    setIsPaused(false);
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

  const ghostGapM = computeGhostGapMeters(activeRoute, hud.distanceM, hud.ghostDistanceM);
  const ghostGapSec = ghostGapM / Math.max(4, hud.speedKmh / 3.6);

  return {
    rideStarted,
    setRideStarted,
    isPaused,
    setIsPaused,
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
    finishRide,
    resetRide,
    resetForRouteChange,
  };
}
