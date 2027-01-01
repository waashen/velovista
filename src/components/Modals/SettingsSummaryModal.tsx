import { useEffect, useRef, useState } from 'react';
import {
  Bluetooth,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  Flag,
  History,
  Keyboard,
  Loader2,
  Monitor,
  RotateCcw,
  Share2,
  Trash2,
  Upload,
  User,
  Video,
  Volume2,
  VolumeX,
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
  buildStravaActivityDescription,
  downloadActivityExport,
  formatStravaAthleteName,
  getStravaActivityEditUrl,
  getStravaActivityUrl,
  type StravaProxyHealth,
  type StravaSession,
} from '../../services/exporters';
import {
  ConnectWithStravaButton,
  PoweredByStravaBadge,
} from '../Strava/ConnectWithStravaButton';
import {
  downloadAllRideScreenshots,
  downloadRideScreenshot,
} from '../../services/rideScreenshots';
import { downloadRideVideoClip } from '../../services/rideVideoRecorder';
import { formatClock } from '../../utils/format';
import { formatDistance, formatWeight } from '../../utils/units';
import {
  SettingsTrainerSection,
  type SettingsModalTrainerProps,
} from './settings/SettingsTrainerSection';
import { SettingsShortcutsSection } from './settings/SettingsShortcutsSection';

export type { SettingsModalTrainerProps };

export interface SettingsModalAudioProps {
  volume: number;
  isMuted: boolean;
  onChangeVolume: (volume: number) => void;
  onToggleMute: () => void;
}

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
  onUploadRide: (ride: RideSummary, overrides?: { title?: string; description?: string }) => void;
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
  trainer?: SettingsModalTrainerProps;
  audio?: SettingsModalAudioProps;
  onOpenReportIssue?: () => void;
}

const SECTION_META: Record<SettingsModalTab, { title: string; subtitle: string }> = {
  summary: {
    title: 'Ride Summary',
    subtitle: 'Review your stats, export activity files, and upload media.',
  },
  settings: {
    title: 'Rider Profile',
    subtitle: 'Display units, physiology thresholds, and audio defaults.',
  },
  trainer: {
    title: 'Trainer & Ride',
    subtitle: 'Bluetooth sensors, desk simulator, and slope resistance feel.',
  },
  graphics: {
    title: 'Graphics',
    subtitle: 'Tune world detail, distance LOD, and shadow softness.',
  },
  strava: {
    title: 'Strava',
    subtitle: 'Connect your account for 1-click VirtualRide uploads.',
  },
  history: {
    title: 'Ride History',
    subtitle: 'Lifetime totals, saved activities, and JSON backups.',
  },
  shortcuts: {
    title: 'Shortcuts',
    subtitle: 'Keyboard controls for shifting, bike computer, and views.',
  },
};

function formatTotalDuration(totalSec: number): string {
  const rounded = Math.max(0, Math.round(totalSec));
  const hrs = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return formatClock(rounded);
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
  trainer,
  audio,
  onOpenReportIssue,
}: SettingsSummaryModalProps) {
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [showAdvancedStrava, setShowAdvancedStrava] = useState(false);
  const [selectedShotIds, setSelectedShotIds] = useState<Set<string>>(() => new Set());
  const [selectedClipIds, setSelectedClipIds] = useState<Set<string>>(() => new Set());
  const [stravaTitleDraft, setStravaTitleDraft] = useState('');
  const [stravaDescDraft, setStravaDescDraft] = useState('');

  const shotIdsKey = (latestSummary?.screenshots ?? []).map((s) => s.id).join(',');
  const clipIdsKey = videoClips.map((c) => c.id).join(',');

  useEffect(() => {
    setSelectedShotIds(new Set((latestSummary?.screenshots ?? []).map((s) => s.id)));
  }, [latestSummary?.id, shotIdsKey]);

  useEffect(() => {
    setSelectedClipIds(new Set(videoClips.map((c) => c.id)));
  }, [latestSummary?.id, clipIdsKey]);

  useEffect(() => {
    if (!latestSummary) {
      setStravaTitleDraft('');
      setStravaDescDraft('');
      return;
    }
    setStravaTitleDraft(`VeloTorq: ${latestSummary.routeName}`);
    setStravaDescDraft(
      buildStravaActivityDescription(latestSummary, settings.unitSystem ?? 'metric'),
    );
  }, [latestSummary?.id, settings.unitSystem]);

  if (!open) return null;

  const unitSystem: UnitSystem = settings.unitSystem ?? 'metric';
  const summaryShots = latestSummary?.screenshots ?? [];
  const totalMediaCount = summaryShots.length + videoClips.length;
  const selectedMediaCount =
    summaryShots.filter((s) => selectedShotIds.has(s.id)).length +
    videoClips.filter((c) => selectedClipIds.has(c.id)).length;

  const wkg = (settings.ftpWatts / Math.max(1, settings.riderWeightKg)).toFixed(2);

  // History summary totals
  const totalRides = history.length;
  const totalDistM = history.reduce((acc, r) => acc + r.distanceM, 0);
  const totalDurSec = history.reduce((acc, r) => acc + r.durationSec, 0);
  const weightedAvgPowerW =
    totalDurSec > 0
      ? Math.round(history.reduce((acc, r) => acc + r.avgPowerW * r.durationSec, 0) / totalDurSec)
      : 0;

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
    a.download = `velotorq-backup-${new Date().toISOString().slice(0, 10)}.json`;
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
            onClick={() =>
              strava.onUploadRide(summary, {
                title: stravaTitleDraft,
                description: stravaDescDraft,
              })
            }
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

  const activeMeta = SECTION_META[tab] ?? SECTION_META.settings;

  const trainerBadge = trainer?.telemetry.connected
    ? 'Live'
    : trainer?.telemetry.simModeActive
      ? 'Sim'
      : null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel settings-shell glass-card"
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Sidebar Navigation */}
        <aside className="settings-sidebar">
          <div className="settings-sidebar-head">
            <h2>Settings</h2>
          </div>

          <nav className="settings-nav" aria-label="Settings sections">
            {latestSummary && (
              <div className="settings-nav-group">
                <button
                  type="button"
                  className={`settings-nav-item ${tab === 'summary' ? 'active' : ''}`}
                  onClick={() => onTabChange('summary')}
                >
                  <span className="settings-nav-label">
                    <Flag size={15} />
                    <span>Ride Summary</span>
                  </span>
                  <span className="settings-nav-dot emerald" />
                </button>
              </div>
            )}

            <div className="settings-nav-group">
              <div className="settings-nav-heading">RIDING</div>
              <button
                type="button"
                className={`settings-nav-item ${tab === 'settings' ? 'active' : ''}`}
                onClick={() => onTabChange('settings')}
              >
                <span className="settings-nav-label">
                  <User size={15} />
                  <span>Rider Profile</span>
                </span>
              </button>
              <button
                type="button"
                className={`settings-nav-item ${tab === 'trainer' ? 'active' : ''}`}
                onClick={() => onTabChange('trainer')}
              >
                <span className="settings-nav-label">
                  <Bluetooth size={15} />
                  <span>Trainer &amp; Ride</span>
                </span>
                {trainerBadge && (
                  <span
                    className={`settings-nav-pill ${trainer?.telemetry.connected ? 'sky' : 'emerald'}`}
                  >
                    {trainerBadge}
                  </span>
                )}
              </button>
              <button
                type="button"
                className={`settings-nav-item ${tab === 'graphics' ? 'active' : ''}`}
                onClick={() => onTabChange('graphics')}
              >
                <span className="settings-nav-label">
                  <Monitor size={15} />
                  <span>Graphics</span>
                </span>
              </button>
            </div>

            <div className="settings-nav-group">
              <div className="settings-nav-heading">DATA &amp; TOOLS</div>
              <button
                type="button"
                className={`settings-nav-item ${tab === 'strava' ? 'active' : ''}`}
                onClick={() => onTabChange('strava')}
              >
                <span className="settings-nav-label">
                  <Share2 size={15} />
                  <span>Strava</span>
                </span>
                {strava?.session && <span className="settings-nav-dot emerald" />}
              </button>
              <button
                type="button"
                className={`settings-nav-item ${tab === 'history' ? 'active' : ''}`}
                onClick={() => onTabChange('history')}
              >
                <span className="settings-nav-label">
                  <History size={15} />
                  <span>Ride History</span>
                </span>
                <span className="settings-nav-pill mono">{history.length}</span>
              </button>
              <button
                type="button"
                className={`settings-nav-item ${tab === 'shortcuts' ? 'active' : ''}`}
                onClick={() => onTabChange('shortcuts')}
              >
                <span className="settings-nav-label">
                  <Keyboard size={15} />
                  <span>Shortcuts</span>
                </span>
              </button>
            </div>
          </nav>
        </aside>

        {/* Right Content Pane */}
        <div className="settings-content">
          <div className="settings-content-header">
            <div>
              <h2>{activeMeta.title}</h2>
              <p className="modal-sub">{activeMeta.subtitle}</p>
            </div>
            <button className="icon-btn" onClick={onClose} aria-label="Close modal">
              <X size={20} />
            </button>
          </div>

          <div className="settings-content-body">
            {tab === 'summary' && latestSummary && (
              <div className="settings-section-stack">
                <div className="settings-card">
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
                  {strava?.session &&
                    !(
                      latestSummary.stravaActivityId ??
                      strava.uploadStateByRideId[latestSummary.id]?.activityId
                    ) && (
                      <div className="strava-edit-panel compact-top">
                        <label className="strava-field">
                          <span>Strava Activity Title (editable)</span>
                          <input
                            type="text"
                            className="text-input"
                            value={stravaTitleDraft}
                            onChange={(e) => setStravaTitleDraft(e.target.value)}
                            placeholder={`VeloTorq: ${latestSummary.routeName}`}
                          />
                        </label>
                        <label className="strava-field">
                          <span>Strava Description (editable — no promo footer added)</span>
                          <textarea
                            className="strava-description-input"
                            value={stravaDescDraft}
                            onChange={(e) => setStravaDescDraft(e.target.value)}
                          />
                        </label>
                      </div>
                    )}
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
                  <p className="muted-tip compact-top">
                    <strong>.FIT</strong> includes the native <code>virtual_activity</code> flag —
                    shows your GPS map on Strava &amp; Garmin without affecting real-world outdoor
                    leaderboards.
                  </p>
                </div>

                {totalMediaCount > 0 && (() => {
                  const activityId =
                    latestSummary.stravaActivityId ??
                    strava?.uploadStateByRideId[latestSummary.id]?.activityId ??
                    null;
                  return (
                    <div className="settings-card screenshot-section">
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
                              {selectedMediaCount === totalMediaCount
                                ? 'Select None'
                                : 'Select All'}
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
                              <div
                                key={clip.id}
                                className={`clip-card ${checked ? 'selected' : ''}`}
                              >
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
                                        <Video
                                          size={11}
                                          style={{ verticalAlign: -1, marginRight: 4 }}
                                        />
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
              </div>
            )}

            {tab === 'settings' && (
              <div className="settings-section-stack">
                <div className="settings-card">
                  <div className="settings-card-header">
                    <div>
                      <h3 className="settings-card-title">Rider Physiology &amp; Units</h3>
                      <p className="settings-card-desc">
                        Used to calculate power/HR zones, physics, and display units.
                      </p>
                    </div>
                    <span className="settings-wkg-pill mono">{wkg} W/kg</span>
                  </div>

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
                      <strong className="mono">
                        {formatWeight(settings.riderWeightKg, unitSystem, 0)}
                      </strong>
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
                </div>

                {audio && (
                  <div className="settings-card">
                    <div className="settings-card-header">
                      <div>
                        <h3 className="settings-card-title">Audio Defaults</h3>
                        <p className="settings-card-desc">
                          Control default volume and mute state for ride videos.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={audio.onToggleMute}
                      >
                        {audio.isMuted || audio.volume === 0 ? (
                          <>
                            <VolumeX size={14} /> Muted
                          </>
                        ) : (
                          <>
                            <Volume2 size={14} /> Sound On
                          </>
                        )}
                      </button>
                    </div>

                    <label className="slider-row">
                      <div className="slider-labels">
                        <span>Default Video Volume</span>
                        <strong className="mono">{audio.isMuted ? 0 : audio.volume}%</strong>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={audio.isMuted ? 0 : audio.volume}
                        onChange={(e) => audio.onChangeVolume(Number(e.target.value))}
                      />
                    </label>
                  </div>
                )}
              </div>
            )}

            {tab === 'trainer' && (
              <SettingsTrainerSection
                settings={settings}
                onUpdateSettings={onUpdateSettings}
                trainer={trainer}
                onOpenReportIssue={onOpenReportIssue}
              />
            )}

            {tab === 'graphics' && (
              <div className="settings-section-stack">
                <div className="settings-card">
                  <div className="slider-row">
                    <div className="slider-labels">
                      <span>3D World Quality</span>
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
                      return <p className="muted-tip">{descriptions[qKey]}</p>;
                    })()}
                  </div>
                </div>

                <div className="settings-card">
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
                              onClick={() =>
                                onUpdateSettings({ ...settings, lodAggressiveness: val })
                              }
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
                        average:
                          'Average: High detail to ~62 m · far silhouettes past 122 m (recommended)',
                        aggressive:
                          'Aggressive: High detail to ~36 m · early silhouettes & grass culling',
                      };
                      return <p className="muted-tip">{lodDescriptions[lKey]}</p>;
                    })()}
                  </div>
                </div>

                <div className="settings-card">
                  <div className="slider-row">
                    <div className="slider-labels">
                      <span>Lighting &amp; Shadows</span>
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
                        'ultra-soft':
                          'Ultra Soft: Crisp main cyclist shadow · wide silky-soft world shadows',
                      };
                      return <p className="muted-tip">{shadowDescriptions[sKey]}</p>;
                    })()}
                  </div>
                </div>

                <p className="muted-tip">
                  Your main cyclist always renders at full resolution, anti-aliasing, and shadow
                  quality across all graphics settings (unless Shadows is Off).
                </p>
              </div>
            )}

            {tab === 'strava' && (
              <div className="settings-section-stack">
                {!strava ? (
                  <div className="settings-card">
                    <p className="muted-tip">Strava integration is not configured in this build.</p>
                  </div>
                ) : (
                  <>
                    <div className="settings-card strava-card">
                      <div className="strava-card-header">
                        <div>
                          <div className="strava-card-title">
                            <span className="strava-dot" />
                            <strong>Strava Account</strong>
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
                        <div className="inline-row" style={{ flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={strava.onDisconnect}
                          >
                            Disconnect Strava
                          </button>
                        </div>
                      ) : (
                        <div
                          className="inline-row"
                          style={{ flexWrap: 'wrap', alignItems: 'center', gap: 12 }}
                        >
                          <ConnectWithStravaButton
                            disabled={!strava.configured}
                            connecting={strava.connecting}
                            onClick={strava.onConnect}
                          />
                          <PoweredByStravaBadge />
                        </div>
                      )}

                      <p className="strava-manual-note">
                        You can also export &amp; upload any ride manually via the{' '}
                        <strong>Upload .FIT to Strava</strong> button in Ride Summary or Ride
                        History.
                      </p>
                    </div>

                    <div className="settings-card">
                      <button
                        type="button"
                        className="settings-disclosure-btn"
                        aria-expanded={showAdvancedStrava}
                        onClick={() => setShowAdvancedStrava((v) => !v)}
                      >
                        <span className="settings-card-title">Advanced Proxy Settings</span>
                        {showAdvancedStrava ? (
                          <ChevronDown size={16} className="muted" />
                        ) : (
                          <ChevronRight size={16} className="muted" />
                        )}
                      </button>

                      {showAdvancedStrava && (
                        <div className="strava-setup-body">
                          <div className="strava-config-grid">
                            <label className="strava-field">
                              <span>Strava Client ID</span>
                              <input
                                type="text"
                                className="text-input mono"
                                placeholder={
                                  strava.clientId ? `${strava.clientId} (auto)` : 'e.g. 123456'
                                }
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
                                    : 'https://velotorq.com'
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
                            <span className="muted-tip">
                              Callback domain: <code>velotorq.com</code>
                            </span>
                          </div>

                          {strava.proxyHealth && (
                            <p
                              className={`strava-health-note ${
                                strava.proxyHealth.ok && strava.proxyHealth.configured
                                  ? 'ok'
                                  : 'warn'
                              }`}
                            >
                              {strava.proxyHealth.ok && strava.proxyHealth.configured
                                ? 'Proxy online and configured with Strava secrets.'
                                : strava.proxyHealth.ok
                                  ? 'Proxy is reachable, but STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET are missing on the Worker.'
                                  : strava.proxyHealth.error ?? 'Proxy health check failed.'}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {tab === 'history' && (
              <div className="settings-section-stack">
                <div className="history-totals-grid">
                  <div className="history-total-tile">
                    <span>Total Rides</span>
                    <strong className="mono">{totalRides}</strong>
                  </div>
                  <div className="history-total-tile">
                    <span>Total Distance</span>
                    <strong className="mono">
                      {formatDistance(totalDistM, unitSystem, 1)}
                    </strong>
                  </div>
                  <div className="history-total-tile">
                    <span>Total Time</span>
                    <strong className="mono">{formatTotalDuration(totalDurSec)}</strong>
                  </div>
                  <div className="history-total-tile">
                    <span>Avg Power</span>
                    <strong className="mono">{weightedAvgPowerW} W</strong>
                  </div>
                </div>

                <div className="settings-card">
                  <div className="settings-card-header">
                    <h3 className="settings-card-title">Saved Rides ({history.length})</h3>
                  </div>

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
                                {formatDistance(item.distanceM, unitSystem, 2)} · Avg{' '}
                                {item.avgPowerW}W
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
                                    <CheckCircle2 size={13} /> View on Strava{' '}
                                    <ExternalLink size={12} />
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
                                  {idx === 0 && <Download size={14} />} .
                                  {exp.extension.toUpperCase()}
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
                </div>

                <div className="settings-card">
                  <div className="settings-card-header">
                    <div>
                      <h3 className="settings-card-title">Data &amp; Backup</h3>
                      <p className="settings-card-desc">
                        Export or restore your ride history as a portable JSON file.
                      </p>
                    </div>
                  </div>
                  {backupStatus && <p className="muted-tip">{backupStatus}</p>}
                  <div className="inline-row" style={{ flexWrap: 'wrap' }}>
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
              </div>
            )}

            {tab === 'shortcuts' && <SettingsShortcutsSection />}
          </div>
        </div>
      </div>
    </div>
  );
}

export default SettingsSummaryModal;
