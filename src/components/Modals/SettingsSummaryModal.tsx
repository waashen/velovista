import { useRef, useState } from 'react';
import { Download, History, RotateCcw, Settings, Trash2, Upload, X } from 'lucide-react';
import type { RideSummary, RiderSettings, RouteDefinition, UnitSystem } from '../../types/ride';
import type { SettingsModalTab } from '../../types/ui';
import { ACTIVITY_EXPORTERS, downloadActivityExport } from '../../services/exporters';
import { formatClock } from '../../utils/format';
import { formatDistance, formatWeight } from '../../utils/units';

interface SettingsSummaryModalProps {
  open: boolean;
  onClose: () => void;
  tab: SettingsModalTab;
  onTabChange: (t: SettingsModalTab) => void;
  settings: RiderSettings;
  onUpdateSettings: (next: RiderSettings) => void;
  history: RideSummary[];
  routes?: RouteDefinition[];
  latestSummary: RideSummary | null;
  onClearHistory: () => void;
  onDeleteRide?: (id: string) => void;
  onExportBackup?: () => string;
  onImportBackup?: (jsonText: string) => Promise<number>;
  onStartNewRide: () => void;
}

export function SettingsSummaryModal({
  open,
  onClose,
  tab,
  onTabChange,
  settings,
  onUpdateSettings,
  history,
  routes,
  latestSummary,
  onClearHistory,
  onDeleteRide,
  onExportBackup,
  onImportBackup,
  onStartNewRide,
}: SettingsSummaryModalProps) {
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);

  if (!open) return null;

  const unitSystem: UnitSystem = settings.unitSystem ?? 'metric';

  const handleExportBackup = () => {
    if (!onExportBackup) return;
    const json = onExportBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `velovista-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupStatus(`Exported ${history.length} ride(s) to JSON backup.`);
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportBackup) return;
    try {
      const text = await file.text();
      const count = await onImportBackup(text);
      setBackupStatus(`Imported ${count} ride(s) from backup.`);
    } catch (err) {
      setBackupStatus(err instanceof Error ? err.message : 'Failed to import backup.');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel wide glass-card"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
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
                <strong className="mono">{formatClock(latestSummary.durationSec)}</strong>
              </div>
              <div className="sum-stat">
                <span>Distance</span>
                <strong className="mono">
                  {formatDistance(latestSummary.distanceM, unitSystem, 2)}
                </strong>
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
            <div className="inline-row compact-top" style={{ flexWrap: 'wrap' }}>
              {ACTIVITY_EXPORTERS.map((exp, idx) => (
                <button
                  key={exp.id}
                  className={`btn ${idx === 0 ? 'btn-primary' : 'btn-outline'}`}
                  onClick={() => downloadActivityExport(exp.id, latestSummary, routes)}
                >
                  <Download size={16} /> Download {exp.label}
                  {exp.primary ? ' · Recommended' : ''}
                </button>
              ))}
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
            <p className="muted-tip compact-top">
              <strong>.FIT</strong> includes the native <code>virtual_activity</code> flag — shows
              your GPS map on Strava &amp; Garmin without affecting real-world outdoor leaderboards.
            </p>
          </div>
        )}

        {tab === 'settings' && (
          <div className="modal-section settings-grid">
            <div className="slider-row">
              <div className="slider-labels">
                <span>Display Units</span>
                <div className="mini-pill-group">
                  <button
                    type="button"
                    className={`mini-pill ${unitSystem === 'metric' ? 'active' : ''}`}
                    onClick={() => onUpdateSettings({ ...settings, unitSystem: 'metric' })}
                  >
                    Metric (km / m / kg)
                  </button>
                  <button
                    type="button"
                    className={`mini-pill ${unitSystem === 'imperial' ? 'active' : ''}`}
                    onClick={() => onUpdateSettings({ ...settings, unitSystem: 'imperial' })}
                  >
                    Imperial (mi / ft / lb)
                  </button>
                </div>
              </div>
            </div>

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
                <strong className="mono">{formatWeight(settings.riderWeightKg, unitSystem, 0)}</strong>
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

            <label className="video-unlink-toggle">
              <input
                type="checkbox"
                checked={Boolean(settings.autoPauseEnabled)}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, autoPauseEnabled: e.target.checked })
                }
              />
              <span>Auto-Pause when pedaling stops (Smart Trainer)</span>
            </label>
          </div>
        )}

        {tab === 'history' && (
          <div className="modal-section">
            {backupStatus && <p className="muted-tip">{backupStatus}</p>}
            {history.length === 0 ? (
              <p className="muted-tip">
                No saved rides yet. Finish a ride to export a Strava-ready .FIT or .TCX file.
              </p>
            ) : (
              <div className="history-list">
                {history.map((item) => (
                  <div key={item.id} className="history-row">
                    <div>
                      <div className="device-name">{item.routeName}</div>
                      <div className="device-status mono">
                        {item.startedAtIso.slice(0, 10)} · {formatClock(item.durationSec)} ·{' '}
                        {formatDistance(item.distanceM, unitSystem, 2)} · Avg {item.avgPowerW}W
                      </div>
                    </div>
                    <div className="ctrl-btns">
                      {ACTIVITY_EXPORTERS.map((exp, idx) => (
                        <button
                          key={exp.id}
                          className={`btn ${idx === 0 ? 'btn-primary' : 'btn-outline'} btn-sm`}
                          onClick={() => downloadActivityExport(exp.id, item, routes)}
                        >
                          {idx === 0 && <Download size={14} />} .{exp.extension.toUpperCase()}
                        </button>
                      ))}
                      {onDeleteRide && (
                        <button
                          className="btn btn-outline btn-sm"
                          onClick={() => onDeleteRide(item.id)}
                          aria-label={`Delete ride ${item.routeName}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="inline-row compact-top" style={{ flexWrap: 'wrap' }}>
              {onExportBackup && (
                <button
                  className="btn btn-outline btn-sm"
                  onClick={handleExportBackup}
                  disabled={history.length === 0}
                >
                  <Download size={14} /> Export Backup (.json)
                </button>
              )}
              {onImportBackup && (
                <>
                  <button
                    className="btn btn-outline btn-sm"
                    onClick={() => backupInputRef.current?.click()}
                  >
                    <Upload size={14} /> Import Backup (.json)
                  </button>
                  <input
                    ref={backupInputRef}
                    type="file"
                    accept=".json,application/json"
                    hidden
                    onChange={(e) => void handleImportBackup(e)}
                  />
                </>
              )}
              {history.length > 0 && (
                <button className="btn btn-outline btn-sm" onClick={onClearHistory}>
                  <Trash2 size={14} /> Clear History
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default SettingsSummaryModal;
