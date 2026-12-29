import {
  Activity,
  Bluetooth,
  Camera,
  Download,
  Eye,
  EyeOff,
  Film,
  HelpCircle,
  ImagePlus,
  Map as MapIcon,
  Maximize,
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

export interface TopHeaderBarProps {
  routeName: string;
  telemetry: TrainerTelemetry;
  activeWorkout: WorkoutDefinition | null;
  videoSource: VideoSourceConfig;
  cameraMode: CameraViewMode;
  isMuted: boolean;
  volume: number;
  isFullscreen: boolean;
  hasInstallPrompt: boolean;
  routeOverlayMode: RouteOverlayMode;
  cinemaHud: boolean;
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
  onPromptInstall: () => void;
  onToggleRouteOverlay: () => void;
  onToggleCinemaHud: () => void;
  onToggleShortcuts: () => void;
  onOpenSettingsModal: () => void;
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
  hasInstallPrompt,
  routeOverlayMode,
  cinemaHud,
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
  onPromptInstall,
  onToggleRouteOverlay,
  onToggleCinemaHud,
  onToggleShortcuts,
  onOpenSettingsModal,
}: TopHeaderBarProps) {
  return (
    <header className="top-bar glass-card">
      <div className="brand-cluster">
        <div className="brand-mark">V</div>
        <div>
          <div className="brand-name">VeloVista</div>
          <div className="route-crumb">{routeName}</div>
        </div>
      </div>

      <div className="top-actions">
        <button
          className={`pill-btn ${telemetry.connected ? 'connected' : ''}`}
          onClick={onOpenTrainerModal}
        >
          <Bluetooth size={15} />
          <span>
            {telemetry.connected
              ? telemetry.deviceName
              : telemetry.simModeActive
                ? 'Desk Sim · Pair Trainer'
                : 'Pair Trainer'}
          </span>
        </button>

        <button className="pill-btn" onClick={onOpenRouteModal}>
          <Film size={15} />
          <span>Route / Video</span>
        </button>

        <button
          className="pill-btn"
          onClick={onOpenGarageModal}
          title="Garage — Bikes, Wheels & Apparel [G]"
        >
          <Shirt size={15} />
          <span>Garage</span>
        </button>

        <button
          className={`pill-btn ${activeWorkout ? 'accent-amber' : ''}`}
          onClick={onOpenWorkoutModal}
        >
          <Activity size={15} />
          <span>{activeWorkout ? activeWorkout.name : 'Workouts'}</span>
        </button>

        {videoSource.kind === 'procedural' && (
          <button
            className="pill-btn"
            onClick={onCycleCamera}
            title="Cycle 3D Camera View [C]"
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
        )}

        {rideStarted && onCaptureScreenshot && (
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

        {rideStarted && onToggleRecordClip && (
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

        <button
          className="icon-btn"
          onClick={onToggleFullscreen}
          title="Toggle Fullscreen [F]"
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
        >
          {isFullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
        </button>

        {hasInstallPrompt && (
          <button
            className="pill-btn"
            onClick={onPromptInstall}
            title="Install VeloVista as a Desktop App"
          >
            <Download size={15} />
            <span>Install App</span>
          </button>
        )}

        <button
          className={`icon-btn ${routeOverlayMode !== 'hidden' ? 'active' : ''}`}
          onClick={onToggleRouteOverlay}
          title="Toggle Route Map Overlay"
          aria-label="Toggle route map overlay"
        >
          <MapIcon size={18} />
        </button>

        <button
          className="icon-btn"
          onClick={onToggleCinemaHud}
          title="Toggle Cinema HUD [H]"
        >
          {cinemaHud ? <Eye size={18} /> : <EyeOff size={18} />}
        </button>

        <button
          className="icon-btn"
          onClick={onToggleShortcuts}
          title="Keyboard Shortcuts [?]"
        >
          <HelpCircle size={18} />
        </button>

        <button
          className="icon-btn"
          onClick={onOpenSettingsModal}
          title="Rider Settings & History"
        >
          <Settings size={18} />
        </button>
      </div>
    </header>
  );
}
