import type {
  ControlMode,
  RideLap,
  RidePauseInterval,
  RideSample,
  RideSummary,
  RiderLoadout,
  RiderSettings,
  RouteDefinition,
  RouteSegment,
  SegmentBestRecord,
  TrainerTelemetry,
  WorkoutDefinition,
} from '../../types/ride';
import { resolveLoadoutPhysics } from '../../data/garageCatalog';
import { inferRiderPosture, stepBikePhysics } from '../../services/physicsEngine';
import {
  isClosedRouteLoop,
  resolveRouteDistance,
  sampleRouteAtDistance,
} from '../../services/routeEngine';
import { smoothGradePct } from '../../services/virtualDrivetrain';
import { computeWorkoutTargetWatts, getWorkoutStepAt } from '../../services/workoutEngine';
import { formatSegmentClock } from '../../utils/format';

export type RideLifecycleState = 'idle' | 'active' | 'paused' | 'finished';

export interface RideHudSnapshot {
  elapsedSec: number;
  distanceM: number;
  routeDistanceM: number;
  uTurnCount: number;
  elevationM: number;
  gradePct: number;
  smoothedGradePct: number;
  speedKmh: number;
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
  routeDistanceM: number;
  uTurnCount: number;
  closedLoopReversed: boolean;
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
  accumPower: number;
  accumSpeed: number;
  accumCad: number;
  accumHr: number;
  hrCount: number;
  sampleTicks: number;
  kj: number;
  smoothedGradePct: number;
}

export type RideSessionEvent =
  | { type: 'notify'; title: string; subtitle: string; toastType: 'info' | 'segment' | 'pb' }
  | { type: 'segment_best'; segmentId: string; timeSec: number }
  | { type: 'erg_target'; watts: number }
  | { type: 'workout_elapsed'; elapsedSec: number }
  | { type: 'workout_complete' };

export interface RideSessionTickInput {
  route: RouteDefinition;
  settings: RiderSettings;
  loadout: RiderLoadout;
  telemetry: TrainerTelemetry;
  controlMode: ControlMode;
  ergTargetWatts: number;
  activeWorkout: WorkoutDefinition | null;
  workoutBiasPct: number;
  simPowerW: number;
  simCadenceRpm: number;
  sprintBoostActive: boolean;
  ghostEnabled: boolean;
  ghostWatts: number;
  segmentBests: SegmentBestRecord;
  flythroughActive?: boolean;
  flythroughSpeedMultiplier?: number;
}

export interface RideSessionCheckpoint {
  routeId: string;
  savedAtMs: number;
  state: RideLifecycleState;
  phys: PhysicsAccumulator;
  pauses: RidePauseInterval[];
  laps: RideLap[];
}

interface LapAccumulator {
  startTimestampMs: number;
  startElapsedSec: number;
  startDistanceM: number;
  accumPower: number;
  maxPowerW: number;
  accumCad: number;
  accumHr: number;
  hrCount: number;
  ticks: number;
  kj: number;
}

const AUTO_PAUSE_IDLE_SEC = 3.0;
const ERG_RELIEF_TRIGGER_SEC = 2.5;
const ERG_RELIEF_RECOVER_SEC = 1.5;

export function createInitialPhysics(route: RouteDefinition): PhysicsAccumulator {
  const startEle = route.points[0]?.elevationM ?? 0;
  const startGrade = route.points[0]?.gradePct ?? 0;
  return {
    speedMps: 0,
    ghostSpeedMps: 0,
    distanceM: 0,
    routeDistanceM: 0,
    uTurnCount: 0,
    closedLoopReversed: false,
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
    lastEleM: startEle,
    segmentsCompleted: 0,
    activeSegId: null,
    activeSegStartSec: 0,
    activeSegReversing: false,
    accumPower: 0,
    accumSpeed: 0,
    accumCad: 0,
    accumHr: 0,
    hrCount: 0,
    sampleTicks: 0,
    kj: 0,
    smoothedGradePct: startGrade,
  };
}

export function computeGhostGapMeters(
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

function createLapAccumulator(nowMs: number, elapsedSec: number, distanceM: number): LapAccumulator {
  return {
    startTimestampMs: nowMs,
    startElapsedSec: elapsedSec,
    startDistanceM: distanceM,
    accumPower: 0,
    maxPowerW: 0,
    accumCad: 0,
    accumHr: 0,
    hrCount: 0,
    ticks: 0,
    kj: 0,
  };
}

/**
 * Pure TypeScript indoor cycling session engine (zero React / DOM dependencies).
 * Owns ride lifecycle, monotonic accumulation, unlimited 1 Hz samples, pause intervals,
 * laps, auto-pause, ERG spiral-of-death relief, and crash-recovery checkpoints.
 */
export class RideSession {
  state: RideLifecycleState = 'idle';
  phys: PhysicsAccumulator;
  pauses: RidePauseInterval[] = [];
  laps: RideLap[] = [];
  autoPaused = false;
  ergReliefActive = false;
  ergReliefTargetWatts: number | null = null;

  private activePauseStartedAtMs: number | null = null;
  private lapAcc: LapAccumulator;
  private lastWorkoutBlockIdx: number | null = null;
  private zeroPedalSec = 0;
  private lowCadenceSec = 0;
  private recoveredCadenceSec = 0;

  constructor(route: RouteDefinition, nowMs: number = Date.now()) {
    this.phys = createInitialPhysics(route);
    this.lapAcc = createLapAccumulator(nowMs, 0, 0);
  }

  get rideStarted(): boolean {
    return this.state !== 'idle';
  }

  get isPaused(): boolean {
    return this.state !== 'active';
  }

  start(nowMs: number = Date.now()): void {
    if (this.state === 'idle' || this.state === 'finished') {
      this.phys.startedAtIso = new Date(nowMs).toISOString();
      this.pauses = [];
      this.laps = [];
      this.activePauseStartedAtMs = null;
      this.autoPaused = false;
      this.zeroPedalSec = 0;
      this.lapAcc = createLapAccumulator(nowMs, 0, 0);
      this.state = 'active';
      return;
    }
    if (this.state === 'paused') {
      this.resume(nowMs);
    }
  }

  pause(nowMs: number = Date.now(), isAuto: boolean = false): void {
    if (this.state !== 'active') return;
    this.state = 'paused';
    this.autoPaused = isAuto;
    this.activePauseStartedAtMs = nowMs;
  }

  resume(nowMs: number = Date.now()): void {
    if (this.state !== 'paused') return;
    if (this.activePauseStartedAtMs !== null && nowMs > this.activePauseStartedAtMs) {
      this.pauses.push({
        pausedAtMs: this.activePauseStartedAtMs,
        resumedAtMs: nowMs,
      });
    }
    this.activePauseStartedAtMs = null;
    this.autoPaused = false;
    this.zeroPedalSec = 0;
    this.state = 'active';
  }

  togglePause(nowMs: number = Date.now()): void {
    if (this.state === 'idle' || this.state === 'finished') {
      this.start(nowMs);
    } else if (this.state === 'paused') {
      this.resume(nowMs);
    } else {
      this.pause(nowMs, false);
    }
  }

  markLap(
    label: string,
    trigger: RideLap['trigger'],
    nowMs: number = Date.now(),
  ): RideLap | null {
    const dur = this.phys.elapsedSec - this.lapAcc.startElapsedSec;
    if (dur < 1 && this.lapAcc.ticks === 0) return null;
    const ticks = Math.max(1, this.lapAcc.ticks);
    const lap: RideLap = {
      label,
      trigger,
      startTimestampMs: this.lapAcc.startTimestampMs,
      endTimestampMs: Math.max(this.lapAcc.startTimestampMs + 1000, nowMs),
      startElapsedSec: this.lapAcc.startElapsedSec,
      endElapsedSec: this.phys.elapsedSec,
      startDistanceM: this.lapAcc.startDistanceM,
      endDistanceM: this.phys.distanceM,
      avgPowerW: Math.round(this.lapAcc.accumPower / ticks),
      maxPowerW: Math.round(this.lapAcc.maxPowerW),
      avgCadenceRpm: Math.round(this.lapAcc.accumCad / ticks),
      avgHeartRateBpm:
        this.lapAcc.hrCount > 0 ? Math.round(this.lapAcc.accumHr / this.lapAcc.hrCount) : null,
      kilojoules: Math.round(this.lapAcc.kj * 10) / 10,
    };
    this.laps.push(lap);
    this.lapAcc = createLapAccumulator(nowMs, this.phys.elapsedSec, this.phys.distanceM);
    return lap;
  }

  private sampleAtCursor(route: RouteDefinition) {
    const p = this.phys;
    const here = sampleRouteAtDistance(route, p.routeDistanceM);
    if (p.closedLoopReversed && isClosedRouteLoop(route)) {
      return { ...here, gradePct: -here.gradePct, reversing: true };
    }
    return here;
  }

  triggerUTurn(route: RouteDefinition): { hud: RideHudSnapshot; events: RideSessionEvent[] } {
    const p = this.phys;
    const L = Math.max(1, route.distanceM);
    const isOpen = !isClosedRouteLoop(route);
    if (isOpen) {
      const cur = Math.max(0, p.routeDistanceM);
      const k = Math.floor(cur / L);
      const rem = cur - k * L;
      const safeRem = Math.max(0.5, Math.min(L - 0.5, rem));
      p.routeDistanceM = (k + 2) * L - safeRem;
    } else {
      p.closedLoopReversed = !p.closedLoopReversed;
    }
    p.uTurnCount += 1;
    p.activeSegId = null;
    p.activeSegStartSec = 0;
    p.smoothedGradePct = -p.smoothedGradePct;

    const resolved = resolveRouteDistance(route, p.routeDistanceM);
    const reversing = resolved.isClosedLoop ? p.closedLoopReversed : resolved.reversing;
    return {
      hud: this.buildHudSnapshot(route),
      events: [
        {
          type: 'notify',
          title: 'U-Turn!',
          subtitle: reversing ? 'Heading back toward Start' : 'Heading toward Finish',
          toastType: 'info',
        },
      ],
    };
  }

  buildHudSnapshot(route: RouteDefinition): RideHudSnapshot {
    const p = this.phys;
    const here = this.sampleAtCursor(route);
    const resolved = resolveRouteDistance(route, p.routeDistanceM);
    const reversing = resolved.isClosedLoop ? p.closedLoopReversed : resolved.reversing;
    const inSeg =
      !reversing && p.activeSegId !== null
        ? (route.segments.find((s) => s.id === p.activeSegId) ?? null)
        : null;
    const effDist = resolved.effectiveDistanceM;

    return {
      elapsedSec: p.elapsedSec,
      distanceM: p.distanceM,
      routeDistanceM: p.routeDistanceM,
      uTurnCount: p.uTurnCount,
      elevationM: here.elevationM,
      gradePct: here.gradePct,
      smoothedGradePct: p.smoothedGradePct,
      speedKmh: p.speedMps * 3.6,
      ghostDistanceM: p.ghostDistanceM,
      ghostSpeedKmh: p.ghostSpeedMps * 3.6,
      isDrafting: false,
      flowCharge: p.flowCharge,
      flowMultiplier: p.flowMultiplier,
      rideXp: p.rideXp,
      activeSegment: inSeg,
      activeSegmentRemainingM: inSeg ? Math.max(0, inSeg.endM - effDist) : 0,
      activeSegmentElapsedSec: inSeg ? p.elapsedSec - p.activeSegStartSec : 0,
    };
  }

  tick(
    totalDtSec: number,
    input: RideSessionTickInput,
    nowMs: number = Date.now(),
  ): { hud: RideHudSnapshot | null; events: RideSessionEvent[] } {
    const events: RideSessionEvent[] = [];
    const safeDt = Math.min(2.0, Math.max(0.001, totalDtSec));

    const rawPowerW = input.telemetry.simModeActive
      ? input.controlMode === 'ERG' && !input.sprintBoostActive
        ? input.ergTargetWatts
        : input.simPowerW + (input.sprintBoostActive ? 180 : 0)
      : input.telemetry.powerW;
    const rawCadenceRpm = input.telemetry.simModeActive
      ? input.simCadenceRpm + (input.sprintBoostActive ? 16 : 0)
      : input.telemetry.cadenceRpm;
    const livePowerW = Number.isFinite(rawPowerW) ? Math.max(0, rawPowerW) : 0;
    const liveCadenceRpm = Number.isFinite(rawCadenceRpm) ? Math.max(0, rawCadenceRpm) : 0;
    const flythrough = Boolean(input.flythroughActive);

    // Auto-pause / auto-resume handling (real smart trainer only; bypassed in flythrough mode)
    if (!flythrough && input.settings.autoPauseEnabled && !input.telemetry.simModeActive) {
      const pedaling = livePowerW >= 5 || liveCadenceRpm > 0;
      if (this.state === 'active') {
        if (!pedaling) {
          this.zeroPedalSec += safeDt;
          if (this.zeroPedalSec >= AUTO_PAUSE_IDLE_SEC) {
            this.pause(nowMs, true);
            events.push({
              type: 'notify',
              title: 'Auto-Paused',
              subtitle: 'Start pedaling to resume',
              toastType: 'info',
            });
            return { hud: this.buildHudSnapshot(input.route), events };
          }
        } else {
          this.zeroPedalSec = 0;
        }
      } else if (this.state === 'paused' && this.autoPaused && pedaling) {
        this.resume(nowMs);
        events.push({
          type: 'notify',
          title: 'Ride Resumed',
          subtitle: 'Pedaling detected',
          toastType: 'info',
        });
      }
    }

    if (this.state !== 'active') {
      return { hud: null, events };
    }

    // ERG spiral-of-death cadence relief (real smart trainer only; bypassed in flythrough mode)
    if (
      !flythrough &&
      input.controlMode === 'ERG' &&
      !input.telemetry.simModeActive &&
      input.ergTargetWatts > 120
    ) {
      if (!this.ergReliefActive) {
        if (liveCadenceRpm > 0 && liveCadenceRpm < 45) {
          this.lowCadenceSec += safeDt;
          if (this.lowCadenceSec >= ERG_RELIEF_TRIGGER_SEC) {
            this.ergReliefActive = true;
            this.ergReliefTargetWatts = Math.max(80, Math.round(input.ergTargetWatts * 0.6));
            this.recoveredCadenceSec = 0;
            events.push({
              type: 'notify',
              title: 'ERG Relief Active',
              subtitle: `Spin back to 60 RPM · Target ${this.ergReliefTargetWatts}W`,
              toastType: 'info',
            });
          }
        } else {
          this.lowCadenceSec = 0;
        }
      } else {
        if (liveCadenceRpm >= 60) {
          this.recoveredCadenceSec += safeDt;
          if (this.recoveredCadenceSec >= ERG_RELIEF_RECOVER_SEC) {
            this.ergReliefActive = false;
            this.ergReliefTargetWatts = null;
            this.lowCadenceSec = 0;
            events.push({
              type: 'notify',
              title: 'ERG Target Restored',
              subtitle: `Back to ${Math.round(input.ergTargetWatts)}W`,
              toastType: 'info',
            });
          }
        } else {
          this.recoveredCadenceSec = 0;
        }
      }
    } else if (this.ergReliefActive) {
      this.ergReliefActive = false;
      this.ergReliefTargetWatts = null;
      this.lowCadenceSec = 0;
      this.recoveredCadenceSec = 0;
    }

    // Sub-step large dt values (e.g. background tabs) for numerical stability
    const loadoutPhys = resolveLoadoutPhysics(input.loadout);
    let remaining = safeDt;
    let lastHud: RideHudSnapshot | null = null;

    while (remaining > 1e-6) {
      const dt = Math.min(0.25, remaining);
      remaining -= dt;
      lastHud = this.stepPhysicsChunk(
        dt,
        input,
        loadoutPhys,
        livePowerW,
        liveCadenceRpm,
        nowMs,
        events,
      );
    }

    return { hud: lastHud, events };
  }

  private stepPhysicsChunk(
    dt: number,
    input: RideSessionTickInput,
    loadoutPhys: {
      bikeWeightKg: number;
      baseCda: number;
      crr: number;
      postureCdaOverrides?: Partial<Record<import('../../types/ride').RiderPostureMode, number>>;
    },
    livePowerW: number,
    liveCadenceRpm: number,
    nowMs: number,
    events: RideSessionEvent[],
  ): RideHudSnapshot {
    const p = this.phys;

    if (input.flythroughActive) {
      const speedMult = Math.max(1, Math.min(30, input.flythroughSpeedMultiplier ?? 1));
      const effPowerW = livePowerW >= 5 ? livePowerW : 220;
      const effCadenceRpm = liveCadenceRpm > 0 ? liveCadenceRpm : 85;
      const here = this.sampleAtCursor(input.route);
      p.smoothedGradePct = smoothGradePct(p.smoothedGradePct, here.gradePct, dt);

      const riderResolved = resolveRouteDistance(input.route, p.routeDistanceM);
      const posture = inferRiderPosture({
        powerW: effPowerW,
        cadenceRpm: effCadenceRpm,
        gradePct: here.gradePct,
        speedKmh: p.speedMps * 3.6,
        ftpWatts: input.settings.ftpWatts,
      });

      const nextRider = stepBikePhysics(
        { speedMps: p.speedMps },
        {
          powerW: effPowerW,
          cadenceRpm: effCadenceRpm,
          gradePct: here.gradePct,
          riderWeightKg: input.settings.riderWeightKg,
          bikeWeightKg: loadoutPhys.bikeWeightKg,
          cda: loadoutPhys.baseCda,
          crr: loadoutPhys.crr,
          elevationM: here.elevationM,
          posture,
          postureCdaOverrides: loadoutPhys.postureCdaOverrides,
          draftingBonus: false,
        },
        dt,
      );
      p.speedMps = nextRider.speedMps;
      const ds = p.speedMps * dt * speedMult;
      p.routeDistanceM += riderResolved.isClosedLoop && p.closedLoopReversed ? -ds : ds;

      const updatedHere = this.sampleAtCursor(input.route);
      p.lastEleM = updatedHere.elevationM;

      const newResolved = resolveRouteDistance(input.route, p.routeDistanceM);
      const newReversing = newResolved.isClosedLoop ? p.closedLoopReversed : newResolved.reversing;
      const newEffective = newResolved.effectiveDistanceM;
      const inSeg = !newReversing
        ? (input.route.segments.find((s) => newEffective >= s.startM && newEffective <= s.endM) ??
          null)
        : null;

      return {
        elapsedSec: p.elapsedSec,
        distanceM: p.distanceM,
        routeDistanceM: p.routeDistanceM,
        uTurnCount: p.uTurnCount,
        elevationM: updatedHere.elevationM,
        gradePct: updatedHere.gradePct,
        smoothedGradePct: p.smoothedGradePct,
        speedKmh: nextRider.speedMps * speedMult * 3.6,
        ghostDistanceM: p.ghostDistanceM,
        ghostSpeedKmh: p.ghostSpeedMps * 3.6,
        isDrafting: false,
        flowCharge: p.flowCharge,
        flowMultiplier: p.flowMultiplier,
        rideXp: p.rideXp,
        activeSegment: inSeg,
        activeSegmentRemainingM: inSeg ? Math.max(0, inSeg.endM - newEffective) : 0,
        activeSegmentElapsedSec: 0,
      };
    }

    // Advance workout block if active in ERG mode
    if (input.activeWorkout && input.controlMode === 'ERG') {
      p.workoutElapsedSec += dt;
      const step = getWorkoutStepAt(input.activeWorkout, p.workoutElapsedSec);
      if (!step.isComplete) {
        if (this.lastWorkoutBlockIdx !== null && step.blockIndex !== this.lastWorkoutBlockIdx) {
          const prevLabel = input.activeWorkout.blocks[this.lastWorkoutBlockIdx]?.label ?? 'Interval';
          this.markLap(prevLabel, 'workout', nowMs);
        }
        this.lastWorkoutBlockIdx = step.blockIndex;
        const nextTarget = computeWorkoutTargetWatts(
          input.settings.ftpWatts,
          step.block.ftpFactor,
          input.workoutBiasPct,
        );
        if (Math.abs(nextTarget - input.ergTargetWatts) >= 1) {
          events.push({ type: 'erg_target', watts: nextTarget });
        }
        events.push({ type: 'workout_elapsed', elapsedSec: p.workoutElapsedSec });
      } else {
        this.markLap(
          input.activeWorkout.blocks[input.activeWorkout.blocks.length - 1]?.label ?? 'Workout',
          'workout',
          nowMs,
        );
        this.lastWorkoutBlockIdx = null;
        events.push({ type: 'workout_complete' });
        events.push({
          type: 'notify',
          title: 'Workout Complete!',
          subtitle: input.activeWorkout.name,
          toastType: 'pb',
        });
      }
    } else {
      this.lastWorkoutBlockIdx = null;
    }

    const here = this.sampleAtCursor(input.route);
    p.smoothedGradePct = smoothGradePct(p.smoothedGradePct, here.gradePct, dt);

    const riderResolved = resolveRouteDistance(input.route, p.routeDistanceM);
    const riderReversing = riderResolved.isClosedLoop
      ? p.closedLoopReversed
      : riderResolved.reversing;
    const ghostResolved = resolveRouteDistance(input.route, p.ghostDistanceM);
    const sameDirection =
      riderResolved.isClosedLoop
        ? !p.closedLoopReversed
        : riderReversing === ghostResolved.reversing;
    const ghostGapM = computeGhostGapMeters(input.route, p.routeDistanceM, p.ghostDistanceM);
    const isDrafting =
      input.ghostEnabled && sameDirection && ghostGapM > 1.5 && ghostGapM < 9 && p.speedMps > 3;

    const posture = inferRiderPosture({
      powerW: livePowerW,
      cadenceRpm: liveCadenceRpm,
      gradePct: here.gradePct,
      speedKmh: p.speedMps * 3.6,
      ftpWatts: input.settings.ftpWatts,
    });

    const nextRider = stepBikePhysics(
      { speedMps: p.speedMps },
      {
        powerW: livePowerW,
        cadenceRpm: liveCadenceRpm,
        gradePct: here.gradePct,
        riderWeightKg: input.settings.riderWeightKg,
        bikeWeightKg: loadoutPhys.bikeWeightKg,
        cda: loadoutPhys.baseCda,
        crr: loadoutPhys.crr,
        elevationM: here.elevationM,
        posture,
        postureCdaOverrides: loadoutPhys.postureCdaOverrides,
        draftingBonus: isDrafting,
      },
      dt,
    );
    p.speedMps = nextRider.speedMps;
    const ds = p.speedMps * dt;
    p.distanceM += ds;
    p.routeDistanceM += riderResolved.isClosedLoop && p.closedLoopReversed ? -ds : ds;
    p.elapsedSec += dt;

    const ghostHere = sampleRouteAtDistance(input.route, p.ghostDistanceM);
    const nextGhost = stepBikePhysics(
      { speedMps: p.ghostSpeedMps },
      {
        powerW: input.ghostWatts,
        cadenceRpm: 88,
        gradePct: ghostHere.gradePct,
        riderWeightKg: input.settings.riderWeightKg,
        bikeWeightKg: input.settings.bikeWeightKg,
        elevationM: ghostHere.elevationM,
      },
      dt,
    );
    p.ghostSpeedMps = nextGhost.speedMps;
    p.ghostDistanceM += p.ghostSpeedMps * dt;

    if (here.elevationM > p.lastEleM) {
      p.elevGainM += here.elevationM - p.lastEleM;
    }
    p.lastEleM = here.elevationM;

    const dKj = (livePowerW * dt) / 1000;
    p.kj += dKj;
    if (livePowerW > p.maxPowerW) p.maxPowerW = livePowerW;
    p.accumPower += livePowerW;
    p.accumSpeed += nextRider.speedKmh;
    p.accumCad += liveCadenceRpm;
    if (input.telemetry.heartRateBpm) {
      p.accumHr += input.telemetry.heartRateBpm;
      p.hrCount += 1;
    }
    p.sampleTicks += 1;

    this.lapAcc.kj += dKj;
    if (livePowerW > this.lapAcc.maxPowerW) this.lapAcc.maxPowerW = livePowerW;
    this.lapAcc.accumPower += livePowerW;
    this.lapAcc.accumCad += liveCadenceRpm;
    if (input.telemetry.heartRateBpm) {
      this.lapAcc.accumHr += input.telemetry.heartRateBpm;
      this.lapAcc.hrCount += 1;
    }
    this.lapAcc.ticks += 1;

    // Flow Streak XP calculation
    const inErgWindow =
      input.controlMode === 'ERG' &&
      Math.abs(livePowerW - input.ergTargetWatts) <= Math.max(8, input.ergTargetWatts * 0.08);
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
    const newResolved = resolveRouteDistance(input.route, p.routeDistanceM);
    const newReversing = newResolved.isClosedLoop ? p.closedLoopReversed : newResolved.reversing;
    if (!newResolved.isClosedLoop && newResolved.lapNumber > riderResolved.lapNumber) {
      events.push({
        type: 'notify',
        title: newResolved.reversing ? 'Finish Turnaround — U-Turn!' : 'Start Turnaround — U-Turn!',
        subtitle: newResolved.reversing ? 'Heading back to Start' : 'Starting outbound leg',
        toastType: 'segment',
      });
    }
    const newEffective = newResolved.effectiveDistanceM;
    if (newReversing && p.activeSegId !== null) {
      p.activeSegId = null;
      p.activeSegStartSec = 0;
      p.activeSegReversing = false;
    }
    const inSeg = !newReversing
      ? (input.route.segments.find((s) => newEffective >= s.startM && newEffective <= s.endM) ?? null)
      : null;

    if (inSeg && p.activeSegId !== inSeg.id) {
      p.activeSegId = inSeg.id;
      p.activeSegStartSec = p.elapsedSec;
      p.activeSegReversing = false;
    } else if (!inSeg && p.activeSegId !== null) {
      const finished = input.route.segments.find((s) => s.id === p.activeSegId);
      const exitedPastEnd =
        !p.activeSegReversing &&
        !newReversing &&
        finished &&
        newEffective > finished.endM &&
        newEffective - finished.endM < 250;
      if (finished && exitedPastEnd) {
        const segTime = p.elapsedSec - p.activeSegStartSec;
        p.segmentsCompleted += 1;
        p.rideXp += 150;
        this.markLap(finished.name, 'segment', nowMs);
        const prevBest = input.segmentBests[finished.id];
        if (!prevBest || segTime < prevBest) {
          events.push({ type: 'segment_best', segmentId: finished.id, timeSec: segTime });
          events.push({
            type: 'notify',
            title: `NEW PR — ${finished.name}!`,
            subtitle: `${formatSegmentClock(segTime)} (+150 XP)`,
            toastType: 'pb',
          });
        } else {
          events.push({
            type: 'notify',
            title: `Finished ${finished.name}`,
            subtitle: `${formatSegmentClock(segTime)} · PR ${formatSegmentClock(prevBest)}`,
            toastType: 'segment',
          });
        }
      }
      p.activeSegId = null;
    }

    // Unlimited 1Hz sample recording for .FIT / .TCX export
    if (p.elapsedSec - p.lastSampleAtSec >= 1) {
      p.lastSampleAtSec = p.elapsedSec;
      p.samples.push({
        timestampMs: nowMs,
        elapsedSec: p.elapsedSec,
        distanceM: p.distanceM,
        elevationM: here.elevationM,
        speedKmh: nextRider.speedKmh,
        powerW: livePowerW,
        cadenceRpm: liveCadenceRpm,
        heartRateBpm: input.telemetry.heartRateBpm,
        lat: here.lat,
        lon: here.lon,
      });
    }

    return {
      elapsedSec: p.elapsedSec,
      distanceM: p.distanceM,
      routeDistanceM: p.routeDistanceM,
      uTurnCount: p.uTurnCount,
      elevationM: here.elevationM,
      gradePct: here.gradePct,
      smoothedGradePct: p.smoothedGradePct,
      speedKmh: nextRider.speedKmh,
      ghostDistanceM: p.ghostDistanceM,
      ghostSpeedKmh: nextGhost.speedKmh,
      isDrafting,
      flowCharge: p.flowCharge,
      flowMultiplier: p.flowMultiplier,
      rideXp: p.rideXp,
      activeSegment: inSeg,
      activeSegmentRemainingM: inSeg ? Math.max(0, inSeg.endM - newEffective) : 0,
      activeSegmentElapsedSec: inSeg ? p.elapsedSec - p.activeSegStartSec : 0,
    };
  }

  jumpToRouteDistance(route: RouteDefinition, targetDistanceM: number): RideHudSnapshot {
    const p = this.phys;
    const maxDist = Math.max(0, route.distanceM);
    const clamped = Number.isFinite(targetDistanceM)
      ? Math.max(0, Math.min(maxDist, targetDistanceM))
      : 0;
    p.routeDistanceM = clamped;
    p.closedLoopReversed = false;
    p.activeSegId = null;
    p.activeSegStartSec = 0;
    p.activeSegReversing = false;
    p.ghostDistanceM = Math.min(maxDist, clamped + 12);

    const here = this.sampleAtCursor(route);
    p.lastEleM = here.elevationM;
    p.smoothedGradePct = here.gradePct;
    return this.buildHudSnapshot(route);
  }

  finish(route: RouteDefinition, nowMs: number = Date.now()): RideSummary {
    if (this.activePauseStartedAtMs !== null && nowMs > this.activePauseStartedAtMs) {
      this.pauses.push({
        pausedAtMs: this.activePauseStartedAtMs,
        resumedAtMs: nowMs,
      });
      this.activePauseStartedAtMs = null;
    }
    this.state = 'finished';
    this.autoPaused = false;
    this.ergReliefActive = false;
    this.ergReliefTargetWatts = null;

    const p = this.phys;
    const ticks = Math.max(1, p.sampleTicks);
    return {
      id: `ride-${nowMs}`,
      routeId: route.id,
      routeName: route.name,
      startedAtIso: p.startedAtIso,
      endedAtIso: new Date(nowMs).toISOString(),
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
      pauses: this.pauses.length > 0 ? [...this.pauses] : undefined,
      laps: this.laps.length > 0 ? [...this.laps] : undefined,
    };
  }

  reset(route: RouteDefinition, startImmediately: boolean = true, nowMs: number = Date.now()): void {
    this.phys = createInitialPhysics(route);
    this.pauses = [];
    this.laps = [];
    this.activePauseStartedAtMs = null;
    this.autoPaused = false;
    this.ergReliefActive = false;
    this.ergReliefTargetWatts = null;
    this.zeroPedalSec = 0;
    this.lowCadenceSec = 0;
    this.recoveredCadenceSec = 0;
    this.lastWorkoutBlockIdx = null;
    this.lapAcc = createLapAccumulator(nowMs, 0, 0);
    this.state = startImmediately ? 'active' : 'idle';
    if (startImmediately) {
      this.phys.startedAtIso = new Date(nowMs).toISOString();
    }
  }

  resetForRouteChange(route: RouteDefinition, nowMs: number = Date.now()): void {
    if (!this.rideStarted) {
      this.reset(route, false, nowMs);
      return;
    }
    const startEle = route.points[0]?.elevationM ?? 0;
    const startGrade = route.points[0]?.gradePct ?? 0;
    this.phys.distanceM = 0;
    this.phys.routeDistanceM = 0;
    this.phys.uTurnCount = 0;
    this.phys.closedLoopReversed = false;
    this.phys.ghostDistanceM = 12;
    this.phys.lastEleM = startEle;
    this.phys.smoothedGradePct = startGrade;
    this.phys.activeSegId = null;
    this.phys.activeSegStartSec = 0;
    this.phys.activeSegReversing = false;
  }

  exportCheckpoint(routeId: string, nowMs: number = Date.now()): RideSessionCheckpoint {
    return {
      routeId,
      savedAtMs: nowMs,
      state: this.state,
      phys: {
        ...this.phys,
        samples: [...this.phys.samples],
      },
      pauses: [...this.pauses],
      laps: [...this.laps],
    };
  }

  restoreCheckpoint(checkpoint: RideSessionCheckpoint, route: RouteDefinition, nowMs: number = Date.now()): void {
    const safePhys = checkpoint.phys ?? ({} as Partial<PhysicsAccumulator>);
    this.phys = {
      ...createInitialPhysics(route),
      ...safePhys,
      routeDistanceM: safePhys.routeDistanceM ?? safePhys.distanceM ?? 0,
      uTurnCount: safePhys.uTurnCount ?? 0,
      closedLoopReversed: safePhys.closedLoopReversed ?? false,
      samples: Array.isArray(safePhys.samples) ? [...safePhys.samples] : [],
    };
    this.pauses = Array.isArray(checkpoint.pauses) ? [...checkpoint.pauses] : [];
    this.laps = Array.isArray(checkpoint.laps) ? [...checkpoint.laps] : [];
    this.state = 'paused';
    this.autoPaused = false;
    this.ergReliefActive = false;
    this.ergReliefTargetWatts = null;
    this.activePauseStartedAtMs = nowMs;
    this.lapAcc = createLapAccumulator(nowMs, this.phys.elapsedSec, this.phys.distanceM);
  }
}
