import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bike,
  Bluetooth,
  Camera,
  Compass,
  Download,
  Eye,
  EyeOff,
  Film,
  HelpCircle,
  ImagePlus,
  Map as MapIcon,
  Maximize,
  Menu,
  Minimize,
  Settings,
  Shirt,
  Square,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  CameraViewMode,
  TrainerTelemetry,
  VideoSourceConfig,
  WorkoutDefinition,
} from '../../types/ride';
import type { RouteOverlayMode } from '../../types/ui';
import { formatClock } from '../../utils/format';
import { getStageControlAvailability } from '../../services/videoSync';

export interface TopHeaderBarProps {
  routeName: string;
  telemetry: TrainerTelemetry;
  activeWorkout: WorkoutDefinition | null;
  videoSource: VideoSourceConfig;
  cameraMode: CameraViewMode;
  isMuted: boolean;
  volume: number;
  isFullscreen: boolean;
  routeOverlayMode: RouteOverlayMode;
  cinemaHud: boolean;
  ghostEnabled?: boolean;
  onToggleGhost?: () => void;
  rideStarted?: boolean;
  screenshotCount?: number;
  onCaptureScreenshot?: () => void;
  isRecordingClip?: boolean;
  recordingClipSec?: number;
  clipCount?: number;
  onToggleRecordClip?: () => void;
  onOpenTrainerModal: () => void;
  onOpenRouteModal: () => void;
  onOpenGarageModal: () => void;
  onOpenWorkoutModal: () => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onChangeVolume: (volume: number) => void;
  onToggleFullscreen: () => void;
  onToggleRouteOverlay: () => void;
  onToggleCinemaHud: () => void;
  onToggleShortcuts: () => void;
  onStartQuickTour?: () => void;
  onToggleQuickTour?: () => void;
  tourActive?: boolean;
  onOpenSettingsModal: () => void;
  onOpenReportIssue?: () => void;
  canInstallApp?: boolean;
  onInstallApp?: () => void;
  devFlythroughAvailable?: boolean;
  devFlythroughActive?: boolean;
  onToggleDevFlythrough?: () => void;
}

export function TopHeaderBar({
  routeName,
  telemetry,
  activeWorkout,
  videoSource,
  cameraMode,
  isMuted,
  volume,
  isFullscreen,
  routeOverlayMode,
  cinemaHud,
  ghostEnabled = true,
  onToggleGhost,
  rideStarted,
  screenshotCount = 0,
  onCaptureScreenshot,
  isRecordingClip = false,
  recordingClipSec = 0,
  clipCount = 0,
  onToggleRecordClip,
  onOpenTrainerModal,
  onOpenRouteModal,
  onOpenGarageModal,
  onOpenWorkoutModal,
  onCycleCamera,
  onToggleMute,
  onChangeVolume,
  onToggleFullscreen,
  onToggleRouteOverlay,
  onToggleCinemaHud,
  onToggleShortcuts,
  onStartQuickTour,
  onToggleQuickTour,
  tourActive = false,
  onOpenSettingsModal,
  onOpenReportIssue,
  canInstallApp = false,
  onInstallApp,
  devFlythroughAvailable = false,
  devFlythroughActive = false,
  onToggleDevFlythrough,
}: TopHeaderBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const stageControls = getStageControlAvailability(videoSource.kind);
  const trainerLabel = telemetry.connected
    ? telemetry.deviceName
    : telemetry.simModeActive
      ? 'Desk Sim · Pair Trainer'
      : 'Pair Trainer';

  const closeAndRun = (fn: () => void) => () => {
    setMenuOpen(false);
    fn();
  };

  return (
    <header className="top-bar glass-card">
      <div className="brand-cluster">
        <div className="brand-mark">V</div>
        <div>
          <div className="brand-name">VeloTorq</div>
          <div className="route-crumb">{routeName}</div>
        </div>
      </div>

      <div className="top-actions">
        {!rideStarted && (
          <>
            <button
              className={`pill-btn ${telemetry.connected ? 'connected' : ''}`}
              data-tour="pair-trainer"
              onClick={onOpenTrainerModal}
            >
              <Bluetooth size={15} />
              <span>{trainerLabel}</span>
            </button>

            <button
              className="pill-btn"
              data-tour="route-video"
              onClick={onOpenRouteModal}
            >
              <Film size={15} />
              <span>Route / Video</span>
            </button>

            <button
              className="pill-btn"
              data-tour="garage"
              onClick={onOpenGarageModal}
              title="Garage — Bikes, Wheels & Apparel [G]"
            >
              <Shirt size={15} />
              <span>Garage</span>
            </button>

            <button
              className={`pill-btn ${activeWorkout ? 'accent-amber' : ''}`}
              data-tour="workouts"
              onClick={onOpenWorkoutModal}
            >
              <Activity size={15} />
              <span>{activeWorkout ? activeWorkout.name : 'Workouts'}</span>
            </button>

            {canInstallApp && onInstallApp && (
              <button
                type="button"
                className="pill-btn"
                onClick={onInstallApp}
                title="Install VeloTorq as a desktop app"
              >
                <Download size={15} />
                <span>Install App</span>
              </button>
            )}
          </>
        )}

        {devFlythroughAvailable && onToggleDevFlythrough && (
          <button
            type="button"
            className={`pill-btn ${devFlythroughActive ? 'accent-amber' : ''}`}
            disabled={!stageControls.canExploreRoute3D && !devFlythroughActive}
            onClick={onToggleDevFlythrough}
            title={
              !stageControls.canExploreRoute3D && !devFlythroughActive
                ? '3D Route Explorer is only available in 3D Scenic World mode'
                : 'Localhost-only 3D Route Explorer (no recording/PBs/Strava)'
            }
          >
            <Compass size={15} />
            <span>{devFlythroughActive ? 'Exit Explore' : 'Explore'}</span>
          </button>
        )}

        <button
          type="button"
          className="pill-btn"
          disabled={!stageControls.canCycleCamera3D}
          onClick={onCycleCamera}
          title={
            !stageControls.canCycleCamera3D
              ? '3D camera views are only available in 3D Scenic World mode'
              : 'Cycle 3D Camera View [C]'
          }
        >
          <Camera size={15} />
          <span>
            {cameraMode === 'chase'
              ? 'Chase'
              : cameraMode === 'pov'
                ? 'POV'
                : cameraMode === 'side'
                  ? 'Side'
                  : 'Drone'}
          </span>
        </button>

        {videoSource.kind !== 'youtube' && rideStarted && onCaptureScreenshot && (
          <button
            className="pill-btn"
            onClick={onCaptureScreenshot}
            title="Capture ride screenshot"
            aria-label="Capture ride screenshot"
          >
            <ImagePlus size={15} />
            <span>Shot</span>
            {screenshotCount > 0 && <span className="mono">{screenshotCount}</span>}
          </button>
        )}

        {videoSource.kind !== 'youtube' && rideStarted && onToggleRecordClip && (
          <button
            className={`pill-btn ${isRecordingClip ? 'recording' : ''}`}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleRecordClip();
            }}
            title={
              isRecordingClip
                ? 'Stop recording clip (auto-stops at 15s)'
                : 'Record ride video clip (max 15s)'
            }
            aria-label={isRecordingClip ? 'Stop recording ride video' : 'Record ride video clip'}
          >
            {isRecordingClip ? (
              <>
                <Square size={11} fill="currentColor" />
                <span className="mono">{formatClock(recordingClipSec)}/0:15</span>
              </>
            ) : (
              <>
                <Video size={15} />
                <span>Rec</span>
                {clipCount > 0 && <span className="mono">{clipCount}</span>}
              </>
            )}
          </button>
        )}

        {rideStarted && (
          <div className="audio-ctrl-group">
            <button
              className="audio-mute-btn"
              onClick={onToggleMute}
              title="Mute / Unmute Video Audio [U]"
              aria-label={isMuted ? 'Unmute video' : 'Mute video'}
            >
              {isMuted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            {videoSource.kind !== 'procedural' && (
              <input
                type="range"
                className="volume-slider"
                min={0}
                max={100}
                step={5}
                value={isMuted ? 0 : volume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  onChangeVolume(v);
                }}
                aria-label="Video volume"
              />
            )}
          </div>
        )}

        {(onToggleQuickTour || onStartQuickTour) && (
          <button
            type="button"
            className={`pill-btn tour-pill-btn ${tourActive ? 'connected' : ''}`}
            aria-pressed={tourActive}
            onClick={onToggleQuickTour ?? onStartQuickTour}
            title={tourActive ? 'Turn off Quick Tour' : 'Start Quick Tour'}
          >
            <Compass size={16} />
            <span>Tour</span>
          </button>
        )}

        <div className="top-menu-wrap" ref={menuRef}>
          <button
            type="button"
            className={`pill-btn ${menuOpen ? 'connected' : ''}`}
            data-tour="top-menu"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-label="Open menu"
          >
            <Menu size={16} />
            <span>Menu</span>
          </button>

          {menuOpen && (
            <div className="top-menu-popover glass-card" role="menu">
              {rideStarted && (
                <>
                  <button
                    type="button"
                    className="top-menu-item"
                    role="menuitem"
                    onClick={closeAndRun(onOpenTrainerModal)}
                  >
                    <span className="top-menu-item-label">
                      <Bluetooth size={15} />
                      <span>Pair Trainer</span>
                    </span>
                    <span className={`top-menu-badge ${telemetry.connected ? 'on' : ''}`}>
                      {telemetry.connected
                        ? 'Live'
                        : telemetry.simModeActive
                          ? 'Sim'
                          : 'Off'}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="top-menu-item"
                    role="menuitem"
                    onClick={closeAndRun(onOpenRouteModal)}
                  >
                    <span className="top-menu-item-label">
                      <Film size={15} />
                      <span>Route / Video</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    className="top-menu-item"
                    role="menuitem"
                    onClick={closeAndRun(onOpenGarageModal)}
                  >
                    <span className="top-menu-item-label">
                      <Shirt size={15} />
                      <span>Garage</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    className="top-menu-item"
                    role="menuitem"
                    onClick={closeAndRun(onOpenWorkoutModal)}
                  >
                    <span className="top-menu-item-label">
                      <Activity size={15} />
                      <span>Workouts</span>
                    </span>
                    {activeWorkout && (
                      <span className="top-menu-badge amber">{activeWorkout.name}</span>
                    )}
                  </button>

                  <div className="top-menu-divider" />
                </>
              )}

              {onToggleGhost && (
                <button
                  type="button"
                  className="top-menu-item"
                  role="menuitem"
                  onClick={onToggleGhost}
                >
                  <span className="top-menu-item-label">
                    <Bike size={15} />
                    <span>Ghost Pacer</span>
                  </span>
                  <span className={`top-menu-badge ${ghostEnabled ? 'on' : ''}`}>
                    {ghostEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>
              )}

              <button
                type="button"
                className="top-menu-item"
                role="menuitem"
                onClick={closeAndRun(onToggleRouteOverlay)}
              >
                <span className="top-menu-item-label">
                  <MapIcon size={15} />
                  <span>Expanded Route Map</span>
                </span>
                <span className={`top-menu-badge ${routeOverlayMode === 'expanded' ? 'on' : ''}`}>
                  {routeOverlayMode === 'expanded' ? 'Close' : 'Open'}
                </span>
              </button>

              <button
                type="button"
                className="top-menu-item"
                role="menuitem"
                onClick={onToggleCinemaHud}
              >
                <span className="top-menu-item-label">
                  {cinemaHud ? <Eye size={15} /> : <EyeOff size={15} />}
                  <span>Cinema HUD</span>
                </span>
                <span className={`top-menu-badge ${cinemaHud ? 'on' : ''}`}>
                  {cinemaHud ? 'On' : 'Off'}
                </span>
              </button>

              <button
                type="button"
                className="top-menu-item"
                role="menuitem"
                onClick={onToggleFullscreen}
              >
                <span className="top-menu-item-label">
                  {isFullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
                  <span>Fullscreen</span>
                </span>
                <span className={`top-menu-badge ${isFullscreen ? 'on' : ''}`}>
                  {isFullscreen ? 'Exit' : 'Enter'}
                </span>
              </button>

              <div className="top-menu-divider" />

              <button
                type="button"
                className="top-menu-item"
                role="menuitem"
                onClick={closeAndRun(onOpenSettingsModal)}
              >
                <span className="top-menu-item-label">
                  <Settings size={15} />
                  <span>Settings &amp; History</span>
                </span>
              </button>

              {onStartQuickTour && (
                <button
                  type="button"
                  className="top-menu-item"
                  role="menuitem"
                  onClick={closeAndRun(onStartQuickTour)}
                >
                  <span className="top-menu-item-label">
                    <Compass size={15} />
                    <span>Quick Tour</span>
                  </span>
                </button>
              )}

              <button
                type="button"
                className="top-menu-item"
                role="menuitem"
                onClick={closeAndRun(onToggleShortcuts)}
              >
                <span className="top-menu-item-label">
                  <HelpCircle size={15} />
                  <span>Keyboard Shortcuts</span>
                </span>
              </button>

              {onOpenReportIssue && (
                <button
                  type="button"
                  className="top-menu-item"
                  role="menuitem"
                  onClick={closeAndRun(onOpenReportIssue)}
                >
                  <span className="top-menu-item-label">
                    <AlertTriangle size={15} />
                    <span>Report Trainer Issue</span>
                  </span>
                </button>
              )}

              {canInstallApp && onInstallApp && (
                <button
                  type="button"
                  className="top-menu-item"
                  role="menuitem"
                  onClick={closeAndRun(onInstallApp)}
                >
                  <span className="top-menu-item-label">
                    <Download size={15} />
                    <span>Install App</span>
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
