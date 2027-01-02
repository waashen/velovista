import { Activity, Play, X } from 'lucide-react';
import type { WorkoutDefinition } from '../../types/ride';
import { BUILT_IN_WORKOUTS } from '../../data/presets';
import { getPowerZone } from '../../services/powerZones';

interface WorkoutModalProps {
  open: boolean;
  onClose: () => void;
  ftpWatts: number;
  activeWorkoutId: string | null;
  onStartWorkout: (w: WorkoutDefinition) => void;
  onClearWorkout: () => void;
}

export function WorkoutModal({
  open,
  onClose,
  ftpWatts,
  activeWorkoutId,
  onStartWorkout,
  onClearWorkout,
}: WorkoutModalProps) {
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel wide glass-card"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h2>Structured ERG Workouts</h2>
            <p className="modal-sub">
              Auto-adjusts trainer resistance to exact watt targets based on your {ftpWatts}W FTP — zero shifting required.
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={20} />
          </button>
        </div>

        <div className="workout-list">
          {BUILT_IN_WORKOUTS.map((wo) => {
            const active = wo.id === activeWorkoutId;
            return (
              <div key={wo.id} className={`workout-card ${active ? 'selected' : ''}`}>
                <div className="workout-card-head">
                  <div>
                    <div className="workout-title">
                      <Activity size={16} /> {wo.name}
                    </div>
                    <p className="workout-desc">{wo.description}</p>
                  </div>
                  <div className="workout-actions">
                    <span className="mono workout-dur">{Math.round(wo.totalSec / 60)} min</span>
                    {active ? (
                      <button className="btn btn-outline btn-sm" onClick={onClearWorkout}>
                        End
                      </button>
                    ) : (
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          onStartWorkout(wo);
                          onClose();
                        }}
                      >
                        <Play size={14} /> Start ERG
                      </button>
                    )}
                  </div>
                </div>

                {/* Interval block bars preview */}
                <div className="workout-bars" aria-hidden="true">
                  {wo.blocks.map((b, i) => {
                    const z = getPowerZone(ftpWatts * b.ftpFactor, ftpWatts);
                    return (
                      <div
                        key={i}
                        className="wo-bar-seg"
                        title={`${b.label}: ${Math.round(ftpWatts * b.ftpFactor)}W (${b.durationSec}s)`}
                        style={{
                          flexGrow: b.durationSec,
                          height: `${Math.max(20, Math.min(100, b.ftpFactor * 68))}%`,
                          backgroundColor: z.color,
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
