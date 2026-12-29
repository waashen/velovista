import { Minus, Plus, SlidersHorizontal, Zap } from 'lucide-react';
import type { ControlMode, WorkoutDefinition } from '../types/ride';
import { ZONE_PRESETS, getPowerZone } from '../services/powerZones';
import { getWorkoutStepAt } from '../services/workoutEngine';

interface ResistanceDeckProps {
  mode: ControlMode;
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
}

export function ResistanceDeck({
  mode,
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
}: ResistanceDeckProps) {
  const zone = getPowerZone(ergTargetWatts, ftpWatts);

  const activeStep = activeWorkout ? getWorkoutStepAt(activeWorkout, workoutElapsedSec) : null;
  const currentBlockInfo =
    activeStep && !activeStep.isComplete
      ? {
          label: activeStep.block.label,
          remainingSec: Math.ceil(activeStep.blockRemainingSec),
          progress: Math.min(
            1,
            activeStep.blockElapsedSec / Math.max(1, activeStep.block.durationSec),
          ),
          nextLabel: activeWorkout?.blocks[activeStep.blockIndex + 1]?.label ?? 'Finish',
        }
      : null;

  const fmtSec = (s: number) => {
    const m = Math.floor(s / 60);
    const rem = Math.floor(s % 60);
    return `${m}:${rem.toString().padStart(2, '0')}`;
  };

  return (
    <div className="resistance-deck glass-card">
      <div className="deck-top-row">
        <div className="mode-switch" role="tablist" aria-label="Trainer resistance mode">
          <button
            className={`mode-pill ${mode === 'SIM' ? 'active-sim' : ''}`}
            onClick={() => onModeChange('SIM')}
          >
            <SlidersHorizontal size={12} />
            <span>SIM</span>
          </button>
          <button
            className={`mode-pill ${mode === 'ERG' ? 'active-erg' : ''}`}
            onClick={() => onModeChange('ERG')}
          >
            <Zap size={12} />
            <span>ERG</span>
          </button>
        </div>
      </div>

      {mode === 'SIM' ? (
        <div className="sim-panel">
          <button
            className="shift-btn"
            onClick={() => onShiftGear(-1)}
            aria-label="Shift down one virtual gear"
            title="Easier gear [↓]"
          >
            <Minus size={18} />
          </button>

          <div className="gear-ratio mono" aria-label={`Virtual gear ${virtualGear} of 24`}>
            <span className="gear-number">{virtualGear}</span>
            <span className="gear-max">/24</span>
          </div>

          <button
            className="shift-btn"
            onClick={() => onShiftGear(1)}
            aria-label="Shift up one virtual gear"
            title="Harder gear [↑]"
          >
            <Plus size={18} />
          </button>
        </div>
      ) : (
        <div className="erg-panel">
          {currentBlockInfo && activeWorkout && (
            <div className="workout-strip">
              <div className="workout-strip-top">
                <span className="workout-block-name">
                  {activeWorkout.name} · <strong>{currentBlockInfo.label}</strong>
                </span>
                <span className="workout-meta">
                  {fmtSec(currentBlockInfo.remainingSec)} · {currentBlockInfo.nextLabel}
                </span>
                <div className="bias-controls">
                  <button onClick={() => onAdjustWorkoutBias(-5)} title="Decrease workout intensity 5%">-5%</button>
                  <span>{workoutBiasPct}%</span>
                  <button onClick={() => onAdjustWorkoutBias(5)} title="Increase workout intensity 5%">+5%</button>
                  <button className="btn-clear-wo" onClick={onStopWorkout}>End</button>
                </div>
              </div>
              <div className="workout-progress-track">
                <div
                  className="workout-progress-fill"
                  style={{ width: `${currentBlockInfo.progress * 100}%`, backgroundColor: zone.color }}
                />
              </div>
            </div>
          )}

          <div className="erg-main-row">
            <div className="erg-btn-group">
              <button className="erg-step-btn" onClick={() => onAdjustErg(-25)}>-25</button>
              <button className="erg-step-btn primary" onClick={() => onAdjustErg(-5)}>-5W</button>
            </div>

            <div className="erg-target-center">
              <div className="erg-value-line">
                <span className="erg-watts">{Math.round(ergTargetWatts)}</span>
                <span className="erg-unit">W</span>
                <span className="zone-badge" style={{ backgroundColor: zone.color }}>
                  {zone.label}
                </span>
              </div>
            </div>

            <div className="erg-btn-group">
              <button className="erg-step-btn primary" onClick={() => onAdjustErg(5)}>+5W</button>
              <button className="erg-step-btn" onClick={() => onAdjustErg(25)}>+25</button>
            </div>
          </div>

          <div className="zone-preset-row">
            {ZONE_PRESETS.map((z) => {
              const target = Math.round(ftpWatts * z.ftpFactor);
              const isNear = Math.abs(ergTargetWatts - target) <= 6;
              return (
                <button
                  key={z.key}
                  className={`zone-chip ${isNear ? 'active' : ''}`}
                  style={{ borderColor: isNear ? z.color : undefined }}
                  onClick={() => onSelectZone(z.ftpFactor)}
                >
                  <span className="zone-name" style={{ color: z.color }}>{z.label}</span>
                  <span className="zone-w">{target}W</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
