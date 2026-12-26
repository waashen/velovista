import { useRef, useState } from 'react';
import { Box, Film, Globe, Mountain, Sparkles, Upload, X, Youtube } from 'lucide-react';
import type {
  GhostVisualStyle,
  RouteDefinition,
  ScenicTheme,
  UnitSystem,
  VideoSourceConfig,
} from '../../types/ride';
import { YOUTUBE_POV_PRESETS } from '../../data/presets';
import { extractYouTubeVideoId } from '../../services/videoSync';
import { parseGpxToRoute } from '../../services/routeEngine';
import { formatDistance, formatElevation } from '../../utils/units';

interface RouteVideoModalProps {
  open: boolean;
  onClose: () => void;
  routes: RouteDefinition[];
  selectedRouteId: string;
  onSelectRoute: (route: RouteDefinition) => void;
  onImportGpxRoute: (route: RouteDefinition) => void;
  videoSource: VideoSourceConfig;
  onSelectVideoSource: (src: VideoSourceConfig) => void;
  baseVideoWatts: number;
  onChangeBaseVideoWatts: (w: number) => void;
  unlinkVideoSpeedFromPower: boolean;
  onChangeUnlinkVideoSpeed: (unlinked: boolean) => void;
  ghostStyle: GhostVisualStyle;
  onChangeGhostStyle: (style: GhostVisualStyle) => void;
  customModelName: string | null;
  onImportCustomModel: (url: string, fileName: string) => void;
  onClearCustomModel: () => void;
  unitSystem?: UnitSystem;
}

export function RouteVideoModal({
  open,
  onClose,
  routes,
  selectedRouteId,
  onSelectRoute,
  onImportGpxRoute,
  videoSource,
  onSelectVideoSource,
  baseVideoWatts,
  onChangeBaseVideoWatts,
  unlinkVideoSpeedFromPower,
  onChangeUnlinkVideoSpeed,
  ghostStyle,
  onChangeGhostStyle,
  customModelName,
  onImportCustomModel,
  onClearCustomModel,
  unitSystem = 'metric',
}: RouteVideoModalProps) {
  const [ytInput, setYtInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const videoFileRef = useRef<HTMLInputElement | null>(null);
  const gpxFileRef = useRef<HTMLInputElement | null>(null);
  const glbFileRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleLoadGlb = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    const url = URL.createObjectURL(file);
    onImportCustomModel(url, file.name);
  };

  const handleLoadLocalVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    const url = URL.createObjectURL(file);
    onSelectVideoSource({ kind: 'local', objectUrl: url, fileName: file.name });
    onClose();
  };

  const handleLoadGpx = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setErrorMsg(null);
      const text = await file.text();
      const parsed = parseGpxToRoute(text, file.name);
      onImportGpxRoute(parsed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse GPX file.');
    }
  };

  const handleUseYouTube = () => {
    const id = extractYouTubeVideoId(ytInput);
    if (!id) {
      setErrorMsg('Please paste a valid YouTube URL (watch?v=, youtu.be/, or video ID).');
      return;
    }
    setErrorMsg(null);
    onSelectVideoSource({ kind: 'youtube', videoId: id, title: 'Custom YouTube POV' });
    onClose();
  };

  const themes: Array<{ id: ScenicTheme; label: string; desc: string }> = [
    { id: 'alpine', label: 'Alpine Sunrise', desc: 'Snow peaks & pines' },
    { id: 'coastal', label: 'Pacific Sunset', desc: 'Ocean cliffs & palms' },
    { id: 'kyoto', label: 'Kyoto Bamboo', desc: 'Lanterns & cedar hills' },
  ];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel wide glass-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>Routes & POV Video Source</h2>
            <p className="modal-sub">
              Pair any elevation route with our 3D road world, your own MP4/MOV video, or a YouTube cycling POV.
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={20} />
          </button>
        </div>

        {errorMsg && <div className="alert-box error">{errorMsg}</div>}

        <div className="modal-section">
          <div className="section-label-row">
            <h3>
              <Mountain size={16} /> Elevation Route (drives trainer resistance)
            </h3>
            <button className="btn btn-outline btn-sm" onClick={() => gpxFileRef.current?.click()}>
              <Upload size={14} /> Import .GPX
            </button>
            <input
              ref={gpxFileRef}
              type="file"
              accept=".gpx,application/gpx+xml"
              hidden
              onChange={handleLoadGpx}
            />
          </div>

          <div className="route-grid">
            {routes.map((r) => {
              const selected = r.id === selectedRouteId;
              return (
                <button
                  key={r.id}
                  className={`route-card ${selected ? 'selected' : ''}`}
                  onClick={() => onSelectRoute(r)}
                >
                  <div className="route-card-title">{r.name}</div>
                  <div className="route-card-sub">{r.subtitle}</div>
                  <div className="route-card-stats mono">
                    <span>{formatDistance(r.distanceM, unitSystem, 1)}</span>
                    <span>•</span>
                    <span>+{formatElevation(r.elevationGainM, unitSystem)}</span>
                    <span>•</span>
                    <span>max {r.maxGradePct}%</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="modal-section">
          <h3>
            <Film size={16} /> Video Playback Source
          </h3>

          <div className="source-block">
            <div className="source-block-title">
              <Globe size={15} /> Built-In 3D Scenic Worlds (Three.js WebGL · real shadows)
            </div>
            <div className="theme-pills">
              {themes.map((t) => {
                const active = videoSource.kind === 'procedural' && videoSource.theme === t.id;
                return (
                  <button
                    key={t.id}
                    className={`theme-pill ${active ? 'active' : ''}`}
                    onClick={() => onSelectVideoSource({ kind: 'procedural', theme: t.id })}
                  >
                    <strong>{t.label}</strong>
                    <span>{t.desc}</span>
                  </button>
                );
              })}
            </div>

            <div className="model-options-row">
              <div className="model-style-toggle">
                <span className="mini-option-label">
                  <Sparkles size={13} /> Ghost Pacer 3D Style
                </span>
                <div className="mini-pill-group">
                  <button
                    className={`mini-pill ${ghostStyle === 'holoreplay' ? 'active' : ''}`}
                    onClick={() => onChangeGhostStyle('holoreplay')}
                  >
                    HoloReplay
                  </button>
                  <button
                    className={`mini-pill ${ghostStyle === 'robopacer' ? 'active' : ''}`}
                    onClick={() => onChangeGhostStyle('robopacer')}
                  >
                    RoboPacer
                  </button>
                </div>
              </div>

              <div className="model-glb-upload">
                <span className="mini-option-label">
                  <Box size={13} /> Custom Rider (.GLB / .GLTF)
                </span>
                <div className="inline-row compact">
                  <button
                    className="btn btn-outline btn-sm"
                    onClick={() => glbFileRef.current?.click()}
                  >
                    <Upload size={13} /> {customModelName ? 'Replace .GLB' : 'Import .GLB'}
                  </button>
                  {customModelName && (
                    <button className="btn btn-outline btn-sm" onClick={onClearCustomModel}>
                      Reset
                    </button>
                  )}
                  <input
                    ref={glbFileRef}
                    type="file"
                    accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
                    hidden
                    onChange={handleLoadGlb}
                  />
                </div>
                {customModelName && (
                  <span className="muted-tip">Loaded: {customModelName}</span>
                )}
              </div>
            </div>
          </div>

          <div className="source-block">
            <div className="source-block-title">
              <Upload size={15} /> Local Cycling Video (MP4 / WebM / MOV — ultra smooth speed sync)
            </div>
            <div className="inline-row">
              <button className="btn btn-outline" onClick={() => videoFileRef.current?.click()}>
                <Film size={16} /> Choose Video File
              </button>
              <span className="muted-tip">
                {videoSource.kind === 'local'
                  ? `Loaded: ${videoSource.fileName}`
                  : 'Best option for offline laptop rides with silky 0.2x–2.5x playback.'}
              </span>
              <input
                ref={videoFileRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/*"
                hidden
                onChange={handleLoadLocalVideo}
              />
            </div>
          </div>

          <div className="source-block">
            <div className="source-block-title">
              <Youtube size={15} /> YouTube POV Cycling Video
            </div>
            <div className="inline-row">
              <input
                type="text"
                className="text-input"
                placeholder="Paste YouTube URL (e.g. https://www.youtube.com/watch?v=...)"
                value={ytInput}
                onChange={(e) => setYtInput(e.target.value)}
              />
              <button className="btn btn-primary" onClick={handleUseYouTube}>
                Load
              </button>
            </div>
            <div className="preset-links">
              {YOUTUBE_POV_PRESETS.map((p) => {
                const isActive =
                  videoSource.kind === 'youtube' && videoSource.videoId === p.videoId;
                return (
                  <button
                    key={p.videoId}
                    type="button"
                    className={`preset-link-chip ${isActive ? 'active' : ''}`}
                    onClick={() => {
                      setErrorMsg(null);
                      setYtInput(`https://www.youtube.com/watch?v=${p.videoId}`);
                      onSelectVideoSource({
                        kind: 'youtube',
                        videoId: p.videoId,
                        title: p.title,
                      });
                      onClose();
                    }}
                  >
                    {p.title}
                  </button>
                );
              })}
            </div>
            {videoSource.kind === 'youtube' && (
              <span className="muted-tip">
                Active: {videoSource.title ?? videoSource.videoId}
              </span>
            )}
          </div>

          <label className="checkbox-row compact-top">
            <input
              type="checkbox"
              checked={unlinkVideoSpeedFromPower}
              onChange={(e) => onChangeUnlinkVideoSpeed(e.target.checked)}
            />
            <span>Do not link playback speed with power (play video at constant 1.0x speed)</span>
          </label>

          <label className={`slider-row compact-top ${unlinkVideoSpeedFromPower ? 'disabled' : ''}`}>
            <div className="slider-labels">
              <span>Video Base Speed Reference (watts that play video at 1.0x speed)</span>
              <strong className="mono">{baseVideoWatts} W</strong>
            </div>
            <input
              type="range"
              min={100}
              max={320}
              step={5}
              disabled={unlinkVideoSpeedFromPower}
              value={baseVideoWatts}
              onChange={(e) => onChangeBaseVideoWatts(Number(e.target.value))}
            />
          </label>
        </div>
      </div>
    </div>
  );
}
