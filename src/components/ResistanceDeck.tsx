import { Minus, Plus, SlidersHorizontal, Zap } from 'lucide-react';
import type { ControlMode, WorkoutDefinition } from '../types/ride';
import { ZONE_PRESETS } from '../data/presets';
import { getPowerZone } from '../services/physicsEngine';

interface ResistanceDeckProps {
  mode: ControlMode;
  onModeChange: (mode: ControlMode) => void;
  virtualGear: number;
  onShiftGear: (delta: number) => void;
  routeGradePct: number;
  effectiveGradePct: number;
  ergTargetWatts: number;
  onAdjustErg: (deltaW: number) => void;
  onSelectZone: (ftpFactor: number) => void;
  ftpWatts: number;
  activeWorkout: WorkoutDefinition | null;
  workoutElapsedSec: number;
  workoutBiasPct: number;
  onAdjustWorkoutBias: (delta: number) => void;
  onStopWorkout: () => void;
  trainerControlReady: boolean;
}

export function ResistanceDeck({
  mode,
  onModeChange,
  virtualGear,
  onShiftGear,
  routeGradePct,
  effectiveGradePct,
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
}: ResistanceDeckProps) {
  const zone = getPowerZone(ergTargetWatts, ftpWatts);

  // Compute active workout block info
  let currentBlockInfo: {
    label: string;
    remainingSec: number;
    progress: number;
    nextLabel: string | null;
  } | null = null;

  if (activeWorkout) {
    let cursor = 0;
    for (let i = 0; i < activeWorkout.blocks.length; i++) {
      const b = activeWorkout.blocks[i];
      if (workoutElapsedSec < cursor + b.durationSec) {
        const into = workoutElapsedSec - cursor;
        currentBlockInfo = {
          label: b.label,
          remainingSec: Math.max(0, Math.ceil(b.durationSec - into)),
          progress: Math.min(1, into / Math.max(1, b.durationSec)),
          nextLabel: activeWorkout.blocks[i + 1]?.label ?? 'Finish',
        };
        break;
      }
      cursor += b.durationSec;
    }
  }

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
            <SlidersHorizontal size={14} />
            <span>SIM · Virtual Shifting</span>
          </button>
          <button
            className={`mode-pill ${mode === 'ERG' ? 'active-erg' : ''}`}
            onClick={() => onModeChange('ERG')}
          >
            <Zap size={14} />
            <span>ERG · Target Power</span>
          </button>
        </div>

        <div className="deck-status-hints">
          <span className="kbd-hint">[M] Mode</span>
          <span className="kbd-hint">[↑/↓] Shift</span>
          <span className={`ftms-dot ${trainerControlReady ? 'ready' : ''}`}>
            {trainerControlReady ? 'FTMS LIVE' : 'LOCAL SIM'}
          </span>
        </div>
      </div>

      {mode === 'SIM' ? (
        <div className="sim-panel">
          <button
            className="shift-btn"
            onClick={() => onShiftGear(-1)}
            aria-label="Shift down one virtual gear"
          >
            <Minus size={22} />
            <span className="shift-sub">EASIER</span>
          </button>

          <div className="gear-center">
            <div className="gear-header">
              <span className="gear-label">VIRTUAL GEAR</span>
              <span className="gear-number">{virtualGear}</span>
              <span className="gear-max">/ 24</span>
            </div>

            <div className="cassette-bar" aria-hidden="true">
              {Array.from({ length: 24 }, (_, idx) => {
                const g = idx + 1;
                const active = g <= virtualGear;
                const current = g === virtualGear;
                return (
                  <div
                    key={g}
                    className={`cassette-tooth ${active ? 'filled' : ''} ${current ? 'current' : ''} ${g === 12 ? 'neutral-mark' : ''}`}
                  />
                );
              })}
            </div>

            <div className="grade-readouts">
              <span>
                Slope: <strong>{routeGradePct >= 0 ? `+${routeGradePct.toFixed(1)}` : routeGradePct.toFixed(1)}%</strong>
              </span>
              <span className="divider-dot">•</span>
              <span>
                Trainer Feel:{' '}
                <strong className={effectiveGradePct > 3 ? 'text-amber' : effectiveGradePct < -1 ? 'text-sky' : ''}>
                  {effectiveGradePct >= 0 ? `+${effectiveGradePct.toFixed(1)}` : effectiveGradePct.toFixed(1)}%
                </strong>
              </span>
              <span className="divider-dot">•</span>
              <span className="muted-tip">Leave physical chain straight</span>
            </div>
          </div>

          <button
            className="shift-btn"
            onClick={() => onShiftGear(1)}
            aria-label="Shift up one virtual gear"
          >
            <Plus size={22} />
            <span className="shift-sub">HARDER</span>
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
                  {fmtSec(currentBlockInfo.remainingSec)} left · Next: {currentBlockInfo.nextLabel}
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
              <span className="erg-sub">
                {Math.round((ergTargetWatts / Math.max(1, ftpWatts)) * 100)}% of {ftpWatts}W FTP · Auto-resistance locks watts at any cadence
              </span>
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
                  <span className="zone-key">[{z.key}]</span>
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
