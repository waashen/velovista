import { Flag, HeartPulse, Pause, Play } from 'lucide-react';
import type { ControlMode, RouteDefinition, WorkoutDefinition } from '../../types/ride';
import type { RideHudSnapshot } from '../../hooks/useRideSimulation';
import { formatClock } from '../../utils/format';
import {
  formatDistance,
  formatDistanceValue,
  formatElevation,
  formatSpeedValue,
  speedUnitLabel,
} from '../../utils/units';
import { resolveRouteDistance } from '../../services/routeEngine';
import { getPowerZone } from '../../services/powerZones';
import { ResistanceDeck } from '../ResistanceDeck';
import { ElevationStrip } from '../ElevationStrip';

export interface BottomCockpitProps {
  route: RouteDefinition;
  hud: RideHudSnapshot;
  displayedPowerW: number;
  displayedCadence: number;
  heartRateBpm: number | null;
  ftpWatts: number;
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
  ghostEnabled: boolean;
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
  ghostEnabled,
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
  const routeLen = Math.max(1, route.distanceM);
  const resolvedRider = resolveRouteDistance(route, hud.distanceM);

  return (
    <footer className="bottom-cockpit">
      {/* Left: Core Live Telemetry Metrics */}
      <div className="metrics-pod glass-card">
        <div className="hero-metric">
          <span className="metric-num mono" style={{ color: powerZone.color }}>
            {Math.round(displayedPowerW)}
          </span>
          <span className="metric-label">WATTS · {powerZone.label.split(' ')[0]}</span>
        </div>

        <div className="sub-metrics-grid">
          <div className="sub-metric">
            <strong className="mono">{Math.round(displayedCadence)}</strong>
            <span>RPM</span>
          </div>
          <div className="sub-metric">
            <strong className="mono">{formatSpeedValue(hud.speedKmh, unitSystem, 1)}</strong>
            <span>{speedUnitLabel(unitSystem)}</span>
          </div>
          <div className="sub-metric">
            <strong className="mono">
              {hud.gradePct >= 0 ? `+${hud.gradePct.toFixed(1)}` : hud.gradePct.toFixed(1)}%
            </strong>
            <span>GRADE</span>
          </div>
          <div className="sub-metric">
            <strong className="mono flex-val">
              {heartRateBpm ?? '--'}
              <HeartPulse size={12} className="text-rose" />
            </strong>
            <span>BPM</span>
          </div>
        </div>

        <div className="video-sync-chip mono">
          <span>
            Video {effectivePlaybackRate.toFixed(2)}x
            {isVideoMode && unlinkVideoSpeedFromPower ? ' (1x)' : ''}
          </span>
          <span>•</span>
          <span>{formatClock(hud.elapsedSec)}</span>
          <span>•</span>
          <span>{formatDistance(hud.distanceM, unitSystem, 2)}</span>
        </div>

        {isVideoMode && (
          <label className="video-unlink-toggle">
            <input
              type="checkbox"
              checked={unlinkVideoSpeedFromPower}
              onChange={(e) => onChangeUnlinkVideoSpeed(e.target.checked)}
            />
            <span>Do not link speed with power</span>
          </label>
        )}
      </div>

      {/* Center: Zero-Shifting Resistance Deck */}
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
      />

      {/* Right: Elevation Profile + Ride Controls */}
      <div className="route-pod glass-card">
        <ElevationStrip
          route={route}
          distanceM={hud.distanceM}
          ghostDistanceM={hud.ghostDistanceM}
          ghostEnabled={ghostEnabled}
        />
        <div className="ride-controls-row">
          <div className="ele-stat mono">
            <span>{formatElevation(hud.elevationM, unitSystem)}</span>
            <span>•</span>
            <span>
              {formatDistanceValue(resolvedRider.effectiveDistanceM, unitSystem, 1)}/
              {formatDistance(routeLen, unitSystem, 1)}
            </span>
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
      </div>
    </footer>
  );
}
