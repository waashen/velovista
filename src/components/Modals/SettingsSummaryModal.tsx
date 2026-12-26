import { Download, History, RotateCcw, Settings, Trash2, X } from 'lucide-react';
import type { RideSummary, RiderSettings } from '../../types/ride';
import { exportRideToTcx } from '../../services/physicsEngine';

interface SettingsSummaryModalProps {
  open: boolean;
  onClose: () => void;
  tab: 'settings' | 'history' | 'summary';
  onTabChange: (t: 'settings' | 'history' | 'summary') => void;
  settings: RiderSettings;
  onUpdateSettings: (next: RiderSettings) => void;
  history: RideSummary[];
  latestSummary: RideSummary | null;
  onClearHistory: () => void;
  onStartNewRide: () => void;
}

function downloadTcx(summary: RideSummary) {
  const xml = exportRideToTcx(summary.samples, summary);
  const blob = new Blob([xml], { type: 'application/vnd.garmin.tcx+xml' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `velovista-${summary.routeId}-${summary.startedAtIso.slice(0, 10)}.tcx`;
  a.click();
  URL.revokeObjectURL(url);
}

function fmtDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h > 0
    ? `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
    : `${m}:${s.toString().padStart(2, '0')}`;
}

export function SettingsSummaryModal({
  open,
  onClose,
  tab,
  onTabChange,
  settings,
  onUpdateSettings,
  history,
  latestSummary,
  onClearHistory,
  onStartNewRide,
}: SettingsSummaryModalProps) {
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel wide glass-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="tab-strip">
            {latestSummary && (
              <button
                className={`tab-btn ${tab === 'summary' ? 'active' : ''}`}
                onClick={() => onTabChange('summary')}
              >
                Ride Summary
              </button>
            )}
            <button
              className={`tab-btn ${tab === 'settings' ? 'active' : ''}`}
              onClick={() => onTabChange('settings')}
            >
              <Settings size={14} /> Rider Settings
            </button>
            <button
              className={`tab-btn ${tab === 'history' ? 'active' : ''}`}
              onClick={() => onTabChange('history')}
            >
              <History size={14} /> Ride History ({history.length})
            </button>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={20} />
          </button>
        </div>

        {tab === 'summary' && latestSummary && (
          <div className="modal-section">
            <h2 className="summary-title">Ride Saved — {latestSummary.routeName}</h2>
            <div className="summary-grid">
              <div className="sum-stat">
                <span>Duration</span>
                <strong className="mono">{fmtDuration(latestSummary.durationSec)}</strong>
              </div>
              <div className="sum-stat">
                <span>Distance</span>
                <strong className="mono">{(latestSummary.distanceM / 1000).toFixed(2)} km</strong>
              </div>
              <div className="sum-stat">
                <span>Avg Power</span>
                <strong className="mono">{latestSummary.avgPowerW} W</strong>
              </div>
              <div className="sum-stat">
                <span>Max Power</span>
                <strong className="mono">{latestSummary.maxPowerW} W</strong>
              </div>
              <div className="sum-stat">
                <span>Energy</span>
                <strong className="mono">{Math.round(latestSummary.kilojoules)} kJ</strong>
              </div>
              <div className="sum-stat">
                <span>XP Earned</span>
                <strong className="mono text-amber">+{latestSummary.xpEarned}</strong>
              </div>
            </div>
            <div className="inline-row compact-top">
              <button className="btn btn-primary" onClick={() => downloadTcx(latestSummary)}>
                <Download size={16} /> Download .TCX (Strava / Garmin)
              </button>
              <button
                className="btn btn-outline"
                onClick={() => {
                  onStartNewRide();
                  onClose();
                }}
              >
                <RotateCcw size={16} /> Start New Ride
              </button>
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div className="modal-section settings-grid">
            <label className="slider-row">
              <div className="slider-labels">
                <span>FTP (Functional Threshold Power)</span>
                <strong className="mono">{settings.ftpWatts} W</strong>
              </div>
              <input
                type="range"
                min={80}
                max={450}
                step={5}
                value={settings.ftpWatts}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, ftpWatts: Number(e.target.value) })
                }
              />
            </label>

            <label className="slider-row">
              <div className="slider-labels">
                <span>Rider Weight</span>
                <strong className="mono">{settings.riderWeightKg} kg</strong>
              </div>
              <input
                type="range"
                min={40}
                max={140}
                step={1}
                value={settings.riderWeightKg}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, riderWeightKg: Number(e.target.value) })
                }
              />
            </label>

            <label className="slider-row">
              <div className="slider-labels">
                <span>Trainer Difficulty (SIM Slope Feel — lower = less shifting!)</span>
                <strong className="mono">{settings.trainerDifficultyPct}%</strong>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={settings.trainerDifficultyPct}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    trainerDifficultyPct: Number(e.target.value),
                  })
                }
              />
            </label>

            <label className="slider-row">
              <div className="slider-labels">
                <span>Video Base Speed Reference Watts</span>
                <strong className="mono">{settings.baseVideoWatts} W</strong>
              </div>
              <input
                type="range"
                min={100}
                max={320}
                step={5}
                value={settings.baseVideoWatts}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, baseVideoWatts: Number(e.target.value) })
                }
              />
            </label>
          </div>
        )}

        {tab === 'history' && (
          <div className="modal-section">
            {history.length === 0 ? (
              <p className="muted-tip">No saved rides yet. Finish a ride to export a Strava-ready .TCX file.</p>
            ) : (
              <>
                <div className="history-list">
                  {history.map((item) => (
                    <div key={item.id} className="history-row">
                      <div>
                        <div className="device-name">{item.routeName}</div>
                        <div className="device-status mono">
                          {item.startedAtIso.slice(0, 10)} · {fmtDuration(item.durationSec)} ·{' '}
                          {(item.distanceM / 1000).toFixed(2)} km · Avg {item.avgPowerW}W
                        </div>
                      </div>
                      <button className="btn btn-outline btn-sm" onClick={() => downloadTcx(item)}>
                        <Download size={14} /> .TCX
                      </button>
                    </div>
                  ))}
                </div>
                <button className="btn btn-outline btn-sm compact-top" onClick={onClearHistory}>
                  <Trash2 size={14} /> Clear History
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
