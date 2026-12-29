import { Flag, HeartPulse, Pause, Play } from 'lucide-react';
import type { ControlMode, RouteDefinition, WorkoutDefinition } from '../../types/ride';
import type { RideHudSnapshot } from '../../hooks/useRideSimulation';
import { formatElevation, formatSpeedValue, speedUnitLabel } from '../../utils/units';
import { resolveRouteDistance } from '../../services/routeEngine';
import { getGradeStyle, getHeartRateZone, getPowerZone } from '../../services/powerZones';
import { ResistanceDeck } from '../ResistanceDeck';

export interface BottomCockpitProps {
  route: RouteDefinition;
  hud: RideHudSnapshot;
  displayedPowerW: number;
  displayedCadence: number;
  heartRateBpm: number | null;
  ftpWatts: number;
  maxHrBpm?: number;
  unitSystem?: 'metric' | 'imperial';
  controlMode: ControlMode;
  onModeChange: (mode: ControlMode) => void;
  virtualGear: number;
  onShiftGear: (delta: number) => void;
  effectiveGradePct: number;
  ergTargetWatts: number;
  onAdjustErg: (deltaW: number) => void;
  onSelectZone: (ftpFactor: number) => void;
  activeWorkout: WorkoutDefinition | null;
  workoutElapsedSec: number;
  workoutBiasPct: number;
  onAdjustWorkoutBias: (delta: number) => void;
  onStopWorkout: () => void;
  trainerControlReady: boolean;
  rideStarted: boolean;
  isPaused: boolean;
  isVideoMode: boolean;
  effectivePlaybackRate: number;
  unlinkVideoSpeedFromPower: boolean;
  onChangeUnlinkVideoSpeed: (unlinked: boolean) => void;
  onStartOrTogglePause: () => void;
  onFinishRide: () => void;
}

export function BottomCockpit({
  route,
  hud,
  displayedPowerW,
  displayedCadence,
  heartRateBpm,
  ftpWatts,
  maxHrBpm = 190,
  unitSystem = 'metric',
  controlMode,
  onModeChange,
  virtualGear,
  onShiftGear,
  effectiveGradePct,
  ergTargetWatts,
  onAdjustErg,
  onSelectZone,
  activeWorkout,
  workoutElapsedSec,
  workoutBiasPct,
  onAdjustWorkoutBias,
  onStopWorkout,
  trainerControlReady,
  rideStarted,
  isPaused,
  isVideoMode,
  effectivePlaybackRate,
  unlinkVideoSpeedFromPower,
  onChangeUnlinkVideoSpeed,
  onStartOrTogglePause,
  onFinishRide,
}: BottomCockpitProps) {
  const powerZone = getPowerZone(displayedPowerW, ftpWatts);
  const hrZone = getHeartRateZone(heartRateBpm, maxHrBpm);
  const gradeStyle = getGradeStyle(hud.gradePct);
  const resolvedRider = resolveRouteDistance(route, hud.distanceM);

  return (
    <footer className="bottom-cockpit">
      {/* Left: Prominent 5-field Telemetry Pod */}
      <div className="metrics-pod glass-card">
        <div className="primary-metrics-row">
          <div className="hero-metric">
            <span className="metric-num mono" style={{ color: powerZone.color }}>
              {Math.round(displayedPowerW)}
            </span>
            <span className="metric-label" style={{ color: powerZone.color }}>
              WATTS · {powerZone.label.split(' ')[0]}
            </span>
          </div>

          <div className="hero-metric">
            <span
              className="metric-num mono"
              style={{ color: hrZone ? hrZone.color : undefined }}
            >
              {heartRateBpm !== null ? Math.round(heartRateBpm) : '--'}
            </span>
            <span
              className="metric-label flex-val"
              style={{ color: hrZone ? hrZone.color : undefined }}
            >
              <HeartPulse size={12} />
              <span>
                BPM{hrZone ? ` · ${hrZone.label.split(' ')[0]}` : ''}
              </span>
            </span>
          </div>
        </div>

        <div className="secondary-metrics-row">
          <div className="sec-metric">
            <strong className="sec-metric-num mono">{Math.round(displayedCadence)}</strong>
            <span>RPM</span>
          </div>
          <div className="sec-metric">
            <strong className="sec-metric-num mono">
              {formatSpeedValue(hud.speedKmh, unitSystem, 1)}
            </strong>
            <span>{speedUnitLabel(unitSystem).toUpperCase()}</span>
          </div>
          <div className="sec-metric">
            <strong
              className={`sec-metric-num mono ${gradeStyle.isExtreme ? 'grade-extreme-pill' : ''}`}
              style={{ color: gradeStyle.color }}
            >
              {hud.gradePct >= 0 ? `+${hud.gradePct.toFixed(1)}` : hud.gradePct.toFixed(1)}%
            </strong>
            <span style={{ color: gradeStyle.isExtreme ? '#ef4444' : gradeStyle.color }}>
              GRADE
            </span>
          </div>
        </div>
      </div>

      {/* Center: Compact Resistance Deck + Time / Distance / Video Speed */}
      <ResistanceDeck
        mode={controlMode}
        onModeChange={onModeChange}
        virtualGear={virtualGear}
        onShiftGear={onShiftGear}
        routeGradePct={hud.gradePct}
        effectiveGradePct={effectiveGradePct}
        ergTargetWatts={ergTargetWatts}
        onAdjustErg={onAdjustErg}
        onSelectZone={onSelectZone}
        ftpWatts={ftpWatts}
        activeWorkout={activeWorkout}
        workoutElapsedSec={workoutElapsedSec}
        workoutBiasPct={workoutBiasPct}
        onAdjustWorkoutBias={onAdjustWorkoutBias}
        onStopWorkout={onStopWorkout}
        trainerControlReady={trainerControlReady}
        elapsedSec={hud.elapsedSec}
        distanceM={hud.distanceM}
        unitSystem={unitSystem}
        isVideoMode={isVideoMode}
        effectivePlaybackRate={effectivePlaybackRate}
        unlinkVideoSpeedFromPower={unlinkVideoSpeedFromPower}
        onChangeUnlinkVideoSpeed={onChangeUnlinkVideoSpeed}
      />

      {/* Right: Compact Ride Controls Pod */}
      <div className="ride-action-pod glass-card">
        <div className="ele-stat mono">
          <span>{formatElevation(hud.elevationM, unitSystem)}</span>
          <span>•</span>
          <span>Lap {resolvedRider.lapNumber}</span>
        </div>
        <div className="ctrl-btns">
          <button className="btn btn-primary btn-sm" onClick={onStartOrTogglePause}>
            {isPaused ? <Play size={14} /> : <Pause size={14} />}
            {isPaused ? 'Ride' : 'Pause'}
          </button>
          {rideStarted && (
            <button className="btn btn-outline btn-sm" onClick={onFinishRide}>
              <Flag size={14} /> Finish
            </button>
          )}
        </div>
      </div>
    </footer>
  );
}
