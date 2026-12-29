import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Download,
  ExternalLink,
  History,
  Link2,
  Loader2,
  Monitor,
  RotateCcw,
  Settings,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import type {
  GraphicsQuality,
  LodAggressiveness,
  RideSummary,
  RideVideoClip,
  RiderSettings,
  RouteDefinition,
  ShadowSoftness,
  UnitSystem,
} from '../../types/ride';
import type { SettingsModalTab } from '../../types/ui';
import type { RideUploadState } from '../../hooks/useStravaSync';
import {
  ACTIVITY_EXPORTERS,
  STRAVA_API_SETTINGS_URL,
  downloadActivityExport,
  formatStravaAthleteName,
  getStravaActivityEditUrl,
  getStravaActivityUrl,
  type StravaProxyHealth,
  type StravaSession,
} from '../../services/exporters';
import {
  downloadAllRideScreenshots,
  downloadRideScreenshot,
} from '../../services/rideScreenshots';
import { downloadRideVideoClip } from '../../services/rideVideoRecorder';
import { formatClock } from '../../utils/format';
import { formatDistance, formatWeight } from '../../utils/units';

export interface SettingsModalStravaProps {
  configured: boolean;
  clientId?: string;
  proxyUrl: string;
  session: StravaSession | null;
  connecting: boolean;
  proxyHealth: StravaProxyHealth | null;
  testingProxy: boolean;
  authError?: string | null;
  uploadStateByRideId: Record<string, RideUploadState>;
  onConnect: () => void;
  onDisconnect: () => void;
  onTestProxy: () => void;
  onUploadRide: (ride: RideSummary) => void;
  onManualUpload: (ride: RideSummary) => void;
}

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
  videoClips?: RideVideoClip[];
  onClearHistory: () => void;
  onDeleteRide?: (id: string) => void;
  onExportBackup?: () => string;
  onImportBackup?: (jsonText: string) => Promise<number>;
  onStartNewRide: () => void;
  strava?: SettingsModalStravaProps;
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
  videoClips = [],
  onClearHistory,
  onDeleteRide,
  onExportBackup,
  onImportBackup,
  onStartNewRide,
  strava,
}: SettingsSummaryModalProps) {
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [selectedShotIds, setSelectedShotIds] = useState<Set<string>>(() => new Set());
  const [selectedClipIds, setSelectedClipIds] = useState<Set<string>>(() => new Set());

  const shotIdsKey = (latestSummary?.screenshots ?? []).map((s) => s.id).join(',');
  const clipIdsKey = videoClips.map((c) => c.id).join(',');

  useEffect(() => {
    setSelectedShotIds(new Set((latestSummary?.screenshots ?? []).map((s) => s.id)));
  }, [latestSummary?.id, shotIdsKey]);

  useEffect(() => {
    setSelectedClipIds(new Set(videoClips.map((c) => c.id)));
  }, [latestSummary?.id, clipIdsKey]);

  if (!open) return null;

  const unitSystem: UnitSystem = settings.unitSystem ?? 'metric';
  const summaryShots = latestSummary?.screenshots ?? [];
  const totalMediaCount = summaryShots.length + videoClips.length;
  const selectedMediaCount =
    summaryShots.filter((s) => selectedShotIds.has(s.id)).length +
    videoClips.filter((c) => selectedClipIds.has(c.id)).length;

  const toggleShot = (id: string) => {
    setSelectedShotIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleClip = (id: string) => {
    setSelectedClipIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleSelectAllMedia = () => {
    if (selectedMediaCount === totalMediaCount) {
      setSelectedShotIds(new Set());
      setSelectedClipIds(new Set());
    } else {
      setSelectedShotIds(new Set(summaryShots.map((s) => s.id)));
      setSelectedClipIds(new Set(videoClips.map((c) => c.id)));
    }
  };

  const handleDownloadSelectedMedia = () => {
    if (!latestSummary) return;
    let delayIdx = 0;
    summaryShots.forEach((shot, idx) => {
      if (!selectedShotIds.has(shot.id)) return;
      const delay = delayIdx * 150;
      delayIdx += 1;
      setTimeout(() => downloadRideScreenshot(latestSummary.routeId, shot, idx), delay);
    });
    videoClips.forEach((clip, idx) => {
      if (!selectedClipIds.has(clip.id)) return;
      const delay = delayIdx * 150;
      delayIdx += 1;
      setTimeout(() => downloadRideVideoClip(latestSummary.routeId, clip, idx), delay);
    });
  };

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

  const renderSummaryStravaAction = (summary: RideSummary) => {
    if (!strava) return null;
    const uploadState = strava.uploadStateByRideId[summary.id];
    const activityId = summary.stravaActivityId ?? uploadState?.activityId ?? null;
    const busy =
      uploadState?.phase === 'exporting' ||
      uploadState?.phase === 'uploading' ||
      uploadState?.phase === 'processing';

    if (activityId) {
      return (
        <a
          className="btn btn-strava"
          href={getStravaActivityUrl(activityId)}
          target="_blank"
          rel="noopener noreferrer"
        >
          <CheckCircle2 size={16} /> View on Strava <ExternalLink size={14} />
        </a>
      );
    }

    if (strava.session) {
      return (
        <>
          <button
            className="btn btn-strava"
            disabled={busy}
            onClick={() => strava.onUploadRide(summary)}
          >
            {busy ? <Loader2 size={16} className="strava-spin" /> : <Upload size={16} />}
            {busy
              ? uploadState.message
              : uploadState?.phase === 'error'
                ? 'Retry Strava Upload'
                : 'Upload to Strava'}
          </button>
          {uploadState?.phase === 'error' && uploadState.error && (
            <span className="strava-error-text">{uploadState.error}</span>
          )}
        </>
      );
    }

    return (
      <button className="btn btn-strava-outline" onClick={() => strava.onManualUpload(summary)}>
        <Upload size={16} /> Upload .FIT to Strava <ExternalLink size={14} />
      </button>
    );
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
              className={`tab-btn ${tab === 'graphics' ? 'active' : ''}`}
              onClick={() => onTabChange('graphics')}
            >
              <Monitor size={14} /> Graphics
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
              {renderSummaryStravaAction(latestSummary)}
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
            {totalMediaCount > 0 && (() => {
              const activityId =
                latestSummary.stravaActivityId ??
                strava?.uploadStateByRideId[latestSummary.id]?.activityId ??
                null;
              return (
                <div className="screenshot-section">
                  <div className="media-section-header">
                    <div className="screenshot-section-title">
                      <Camera size={14} />
                      <strong>
                        Ride Media ({selectedMediaCount}/{totalMediaCount} selected)
                      </strong>
                    </div>
                    <div className="media-header-actions">
                      {totalMediaCount > 1 && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={handleToggleSelectAllMedia}
                        >
                          {selectedMediaCount === totalMediaCount ? 'Select None' : 'Select All'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={selectedMediaCount === 0}
                        onClick={handleDownloadSelectedMedia}
                      >
                        <Download size={13} /> Download Selected ({selectedMediaCount})
                      </button>
                      {activityId && (
                        <a
                          className="btn btn-strava-outline btn-sm"
                          href={getStravaActivityEditUrl(activityId)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <Upload size={13} /> Add Media on Strava <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                  </div>
                  {summaryShots.length > 0 && (
                    <div className="screenshot-grid">
                      {summaryShots.map((shot, idx) => {
                        const checked = selectedShotIds.has(shot.id);
                        return (
                          <div
                            key={shot.id}
                            className={`screenshot-card ${checked ? 'selected' : ''}`}
                          >
                            <img
                              src={shot.dataUrl}
                              alt={`${shot.label} — ${latestSummary.routeName}`}
                              onClick={() => toggleShot(shot.id)}
                            />
                            <div className="screenshot-card-bar">
                              <label className="media-select-label">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleShot(shot.id)}
                                />
                                <div className="screenshot-meta">
                                  <span>{shot.label}</span>
                                  <span className="mono">{formatClock(shot.elapsedSec)}</span>
                                </div>
                              </label>
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() =>
                                  downloadRideScreenshot(latestSummary.routeId, shot, idx)
                                }
                                title="Download screenshot"
                                aria-label={`Download ${shot.label} screenshot`}
                              >
                                <Download size={13} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {videoClips.length > 0 && (
                    <div className="clip-grid">
                      {videoClips.map((clip, idx) => {
                        const checked = selectedClipIds.has(clip.id);
                        return (
                          <div key={clip.id} className={`clip-card ${checked ? 'selected' : ''}`}>
                            <video
                              src={clip.objectUrl}
                              controls
                              muted
                              playsInline
                              preload="metadata"
                            />
                            <div className="screenshot-card-bar">
                              <label className="media-select-label">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleClip(clip.id)}
                                />
                                <div className="screenshot-meta">
                                  <span>
                                    <Video size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
                                    {clip.label} · {clip.durationSec}s
                                  </span>
                                  <span className="mono">
                                    .{clip.extension.toUpperCase()} ·{' '}
                                    {(clip.sizeBytes / (1024 * 1024)).toFixed(2)} MB
                                  </span>
                                </div>
                              </label>
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() =>
                                  downloadRideVideoClip(latestSummary.routeId, clip, idx)
                                }
                                title="Download video clip"
                              >
                                <Download size={13} /> .{clip.extension.toUpperCase()}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <p className="muted-tip">
                    Strava&apos;s public API does not allow automatic photo or video uploads —
                    select the media you want, download it above, and drop it onto the Strava
                    activity edit page (clips are capped at <strong>15s</strong>).
                  </p>
                </div>
              );
            })()}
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
                <span>Max Heart Rate (Max HR)</span>
                <strong className="mono">{settings.maxHrBpm ?? 190} bpm</strong>
              </div>
              <input
                type="range"
                min={130}
                max={220}
                step={1}
                value={settings.maxHrBpm ?? 190}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, maxHrBpm: Number(e.target.value) })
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

            {strava && (
              <div className="strava-card">
                <div className="strava-card-header">
                  <div>
                    <div className="strava-card-title">
                      <span className="strava-dot" />
                      <strong>Strava Integration</strong>
                    </div>
                    <p className="strava-card-sub">
                      {strava.session
                        ? `Connected as ${formatStravaAthleteName(strava.session.athlete)} · VirtualRide .FIT 1-click upload`
                        : '1-click OAuth via Cloudflare Worker proxy (plus instant manual .FIT shortcut).'}
                    </p>
                  </div>
                  {strava.session ? (
                    <span className="strava-badge connected">Connected</span>
                  ) : (
                    <span className="strava-badge">
                      {strava.configured ? 'Ready' : 'Setup Needed'}
                    </span>
                  )}
                </div>

                {strava.authError && (
                  <p className="strava-error-text" role="alert">
                    {strava.authError}
                  </p>
                )}

                {strava.session ? (
                  <div className="strava-connected-body">
                    <div className="inline-row" style={{ flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={strava.onDisconnect}
                      >
                        Disconnect Strava
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="strava-setup-body">
                    <div className="strava-config-grid">
                      <label className="strava-field">
                        <span>Strava Client ID</span>
                        <input
                          type="text"
                          className="text-input mono"
                          placeholder={strava.clientId ? `${strava.clientId} (auto)` : 'e.g. 123456'}
                          value={settings.stravaClientId ?? ''}
                          onChange={(e) =>
                            onUpdateSettings({
                              ...settings,
                              stravaClientId: e.target.value,
                            })
                          }
                        />
                      </label>
                      <label className="strava-field">
                        <span>Cloudflare Worker Proxy URL</span>
                        <input
                          type="url"
                          className="text-input mono"
                          placeholder={
                            strava.proxyUrl
                              ? `${strava.proxyUrl} (auto)`
                              : 'https://app.velovista.workers.dev'
                          }
                          value={settings.stravaProxyUrl ?? ''}
                          onChange={(e) =>
                            onUpdateSettings({
                              ...settings,
                              stravaProxyUrl: e.target.value,
                            })
                          }
                        />
                      </label>
                    </div>

                    <div className="inline-row" style={{ flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-strava"
                        disabled={!strava.configured || strava.connecting}
                        onClick={strava.onConnect}
                      >
                        {strava.connecting ? (
                          <Loader2 size={15} className="strava-spin" />
                        ) : (
                          <Link2 size={15} />
                        )}
                        Connect with Strava
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={!strava.proxyUrl || strava.testingProxy}
                        onClick={strava.onTestProxy}
                      >
                        {strava.testingProxy ? 'Testing…' : 'Test Proxy'}
                      </button>
                      <a
                        className="strava-helper-link"
                        href={STRAVA_API_SETTINGS_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Strava API Settings <ExternalLink size={12} />
                      </a>
                    </div>

                    {strava.proxyHealth && (
                      <p
                        className={`strava-health-note ${
                          strava.proxyHealth.ok && strava.proxyHealth.configured ? 'ok' : 'warn'
                        }`}
                      >
                        {strava.proxyHealth.ok && strava.proxyHealth.configured
                          ? 'Proxy online and configured with Strava secrets.'
                          : strava.proxyHealth.ok
                            ? 'Proxy is reachable, but STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET are missing on the Worker.'
                            : strava.proxyHealth.error ?? 'Proxy health check failed.'}
                      </p>
                    )}

                    <p className="strava-manual-note">
                      No Worker deployed yet? You can still export &amp; upload any ride manually via
                      the <strong>Upload .FIT to Strava</strong> button in Ride Summary or History.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {tab === 'graphics' && (
          <div className="modal-section settings-grid">
            <div className="slider-row">
              <div className="slider-labels">
                <span>3D Graphics Quality</span>
                <div className="mini-pill-group">
                  {(
                    [
                      ['eco', 'Eco'],
                      ['balanced', 'Balanced'],
                      ['ultra', 'Ultra'],
                    ] as ReadonlyArray<readonly [GraphicsQuality, string]>
                  ).map(([val, label]) => {
                    const active = (settings.graphicsQuality ?? 'balanced') === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        className={`mini-pill ${active ? 'active' : ''}`}
                        onClick={() => onUpdateSettings({ ...settings, graphicsQuality: val })}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
              {(() => {
                const qKey: GraphicsQuality = settings.graphicsQuality ?? 'balanced';
                const descriptions: Record<GraphicsQuality, string> = {
                  eco: 'Eco: Full rider quality · 45% lightweight flora · fast terrain · no ambient riders',
                  balanced:
                    'Balanced: Full rider quality · 80% detailed trees · 3-tap terrain · 1 peloton rider',
                  ultra:
                    'Ultra: Full rider quality · 100% detailed trees · 2048px full shadows · 2 peloton riders',
                };
                return (
                  <p className="muted-tip" style={{ marginTop: 4, fontSize: 11.5 }}>
                    {descriptions[qKey]}
                  </p>
                );
              })()}
            </div>

            <div className="slider-row">
              <div className="slider-labels">
                <span>Distance LOD (Far-Object Optimization)</span>
                <div className="mini-pill-group">
                  {(
                    [
                      ['off', 'Off'],
                      ['mild', 'Mild'],
                      ['average', 'Average'],
                      ['aggressive', 'Aggressive'],
                    ] as ReadonlyArray<readonly [LodAggressiveness, string]>
                  ).map(([val, label]) => {
                    const active = (settings.lodAggressiveness ?? 'average') === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        className={`mini-pill ${active ? 'active' : ''}`}
                        onClick={() => onUpdateSettings({ ...settings, lodAggressiveness: val })}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
              {(() => {
                const lKey: LodAggressiveness = settings.lodAggressiveness ?? 'average';
                const lodDescriptions: Record<LodAggressiveness, string> = {
                  off: 'Off: Full detail at all distances (highest GPU/CPU load)',
                  mild: 'Mild: High detail to ~95 m · far silhouettes past 170 m',
                  average: 'Average: High detail to ~62 m · far silhouettes past 122 m (recommended)',
                  aggressive:
                    'Aggressive: High detail to ~36 m · early silhouettes & grass culling',
                };
                return (
                  <p className="muted-tip" style={{ marginTop: 4, fontSize: 11.5 }}>
                    {lodDescriptions[lKey]}
                  </p>
                );
              })()}
            </div>

            <div className="slider-row">
              <div className="slider-labels">
                <span>Shadows</span>
                <div className="mini-pill-group">
                  {(
                    [
                      ['off', 'Off'],
                      ['crisp', 'Crisp'],
                      ['soft', 'Soft'],
                      ['ultra-soft', 'Ultra Soft'],
                    ] as ReadonlyArray<readonly [ShadowSoftness, string]>
                  ).map(([val, label]) => {
                    const active = (settings.shadowSoftness ?? 'soft') === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        className={`mini-pill ${active ? 'active' : ''}`}
                        onClick={() => onUpdateSettings({ ...settings, shadowSoftness: val })}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
              {(() => {
                const sKey: ShadowSoftness = settings.shadowSoftness ?? 'soft';
                const shadowDescriptions: Record<ShadowSoftness, string> = {
                  off: 'Off: All real-time shadows disabled · baked ground contact shadows only (best FPS)',
                  crisp: 'Crisp: Crisp shadows for both main cyclist and world scenery',
                  soft: 'Soft: Crisp main cyclist shadow · soft diffused world shadows (recommended)',
                  'ultra-soft': 'Ultra Soft: Crisp main cyclist shadow · wide silky-soft world shadows',
                };
                return (
                  <p className="muted-tip" style={{ marginTop: 4, fontSize: 11.5 }}>
                    {shadowDescriptions[sKey]}
                  </p>
                );
              })()}
            </div>

            <p className="muted-tip">
              Your main cyclist always renders at full resolution, anti-aliasing, and shadow quality
              across all graphics settings.
            </p>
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
                {history.map((item) => {
                  const uploadState = strava?.uploadStateByRideId[item.id];
                  const activityId = item.stravaActivityId ?? uploadState?.activityId ?? null;
                  const busy =
                    uploadState?.phase === 'exporting' ||
                    uploadState?.phase === 'uploading' ||
                    uploadState?.phase === 'processing';
                  return (
                    <div key={item.id} className="history-row">
                      <div>
                        <div className="device-name">{item.routeName}</div>
                        <div className="device-status mono">
                          {item.startedAtIso.slice(0, 10)} · {formatClock(item.durationSec)} ·{' '}
                          {formatDistance(item.distanceM, unitSystem, 2)} · Avg {item.avgPowerW}W
                        </div>
                        {uploadState?.phase === 'error' && uploadState.error && (
                          <div className="strava-error-text">{uploadState.error}</div>
                        )}
                      </div>
                      <div className="ctrl-btns">
                        {strava &&
                          (activityId ? (
                            <a
                              className="btn btn-strava btn-sm"
                              href={getStravaActivityUrl(activityId)}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <CheckCircle2 size={13} /> Strava <ExternalLink size={12} />
                            </a>
                          ) : strava.session ? (
                            <button
                              className="btn btn-strava btn-sm"
                              disabled={busy}
                              onClick={() => strava.onUploadRide(item)}
                            >
                              {busy ? (
                                <Loader2 size={13} className="strava-spin" />
                              ) : (
                                <Upload size={13} />
                              )}
                              {busy
                                ? 'Syncing…'
                                : uploadState?.phase === 'error'
                                  ? 'Retry'
                                  : 'Strava'}
                            </button>
                          ) : (
                            <button
                              className="btn btn-strava-outline btn-sm"
                              onClick={() => strava.onManualUpload(item)}
                              title="Download .FIT and open Strava manual upload"
                            >
                              <Upload size={13} /> Strava
                            </button>
                          ))}
                        {item.screenshots && item.screenshots.length > 0 && (
                          <button
                            className="btn btn-outline btn-sm"
                            onClick={() => downloadAllRideScreenshots(item)}
                            title={`Download ${item.screenshots.length} ride screenshot(s)`}
                            aria-label={`Download ${item.screenshots.length} screenshots for ${item.routeName}`}
                          >
                            <Camera size={13} /> {item.screenshots.length}
                          </button>
                        )}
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
                  );
                })}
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
