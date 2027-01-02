import { Flag, Pause, Play, Undo2 } from 'lucide-react';
import type { ControlMode, WorkoutDefinition } from '../../types/ride';
import { ResistanceDeck } from '../ResistanceDeck';
import { SimInlineStrip } from './SimInlineStrip';

export interface BottomCockpitProps {
  controlMode: ControlMode;
  onModeChange: (mode: ControlMode) => void;
  virtualGear: number;
  onShiftGear: (delta: number) => void;
  ergTargetWatts: number;
  onAdjustErg: (deltaW: number) => void;
  onSelectZone: (ftpFactor: number) => void;
  ftpWatts: number;
  activeWorkout: WorkoutDefinition | null;
  workoutElapsedSec: number;
  workoutBiasPct: number;
  onAdjustWorkoutBias: (delta: number) => void;
  onStopWorkout: () => void;
  trainerControlReady?: boolean;
  simModeActive: boolean;
  simPowerW: number;
  boostActive: boolean;
  onChangeSimPower: (watts: number) => void;
  onTriggerSprintBoost: () => void;
  rideStarted: boolean;
  isPaused: boolean;
  onStartOrTogglePause: () => void;
  onTriggerUTurn: () => void;
  uTurnDisabled?: boolean;
  onFinishRide: () => void;
  hideFinish?: boolean;
}

/**
 * Left edge rail housing Section C (Virtual Gear / Resistance), optional Desk Sim strip,
 * and Section A (Control buttons), leaving the entire vertical center strip unobstructed.
 */
export function BottomCockpit({
  controlMode,
  onModeChange,
  virtualGear,
  onShiftGear,
  ergTargetWatts,
  onAdjustErg,
  onSelectZone,
  ftpWatts,
  activeWorkout,
  workoutElapsedSec,
  workoutBiasPct,
  onAdjustWorkoutBias,
  onStopWorkout,
  trainerControlReady,
  simModeActive,
  simPowerW,
  boostActive,
  onChangeSimPower,
  onTriggerSprintBoost,
  rideStarted,
  isPaused,
  onStartOrTogglePause,
  onTriggerUTurn,
  uTurnDisabled = false,
  onFinishRide,
  hideFinish = false,
}: BottomCockpitProps) {
  return (
    <aside
      className="hud-left-rail"
      data-tour="resistance-rail"
      aria-label="Ride controls and resistance"
    >
      {rideStarted && simModeActive && (
        <SimInlineStrip
          simPowerW={simPowerW}
          boostActive={boostActive}
          onChangeSimPower={onChangeSimPower}
          onTriggerSprintBoost={onTriggerSprintBoost}
        />
      )}

      {/* Section C: Virtual Gear / ERG Resistance */}
      <ResistanceDeck
        mode={controlMode}
        onModeChange={onModeChange}
        virtualGear={virtualGear}
        onShiftGear={onShiftGear}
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

      {/* Section A: Control Buttons */}
      <div className="ride-action-pod glass-card">
        <div className="ctrl-btns-stack">
          <button
            type="button"
            className="btn btn-primary ctrl-action-btn"
            onClick={onStartOrTogglePause}
          >
            {isPaused ? <Play size={16} /> : <Pause size={16} />}
            {isPaused ? 'Ride' : 'Pause'}
          </button>
          <div className={`ctrl-secondary-row ${rideStarted && !hideFinish ? 'two-col' : ''}`}>
            <button
              type="button"
              className="btn btn-outline ctrl-action-btn"
              onClick={onTriggerUTurn}
              disabled={uTurnDisabled}
              title={
                uTurnDisabled
                  ? 'U-Turn is only available in 3D Scenic World mode'
                  : 'Make a 180° U-Turn [T]'
              }
              aria-label="Make a U-Turn"
            >
              <Undo2 size={16} /> U-Turn
            </button>
            {rideStarted && !hideFinish && (
              <button
                type="button"
                className="btn btn-outline ctrl-action-btn"
                onClick={onFinishRide}
              >
                <Flag size={16} /> Finish
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
