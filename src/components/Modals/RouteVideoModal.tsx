import { useRef, useState } from 'react';
import { Check, Film, Globe, Mountain, Upload, X, Youtube } from 'lucide-react';
import type {
  RouteDefinition,
  ScenicTheme,
  UnitSystem,
  VideoSourceConfig,
} from '../../types/ride';
import {
  YOUTUBE_POV_PRESETS,
  buildRouteSparklinePoints,
  resolveRouteThumbnailUrl,
} from '../../data/presets';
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
  unitSystem = 'metric',
}: RouteVideoModalProps) {
  const [ytInput, setYtInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const gpxFileRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? routes[0];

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

  const themeMeta: Record<ScenicTheme, { label: string; desc: string }> = {
    alpine: { label: 'Alpine Sunrise', desc: 'Snow peaks, spruce & larch' },
    coastal: { label: 'Pacific Sunset', desc: 'Monterey cypress, cliffs & sage' },
    kyoto: { label: 'Kyoto Bamboo', desc: 'Moso bamboo, maples & cedar' },
  };
  const linkedTheme = selectedRoute ? themeMeta[selectedRoute.theme] : themeMeta.alpine;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel wide glass-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>Routes & POV Video Source</h2>
            <p className="modal-sub">
              Ride each elevation route inside its linked 3D world or pair it with a YouTube cycling POV.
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
              const cardTheme = themeMeta[r.theme];
              const sparkline = buildRouteSparklinePoints(r.points, 240, 32);
              const gradientId = `route-spark-${r.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
              return (
                <button
                  key={r.id}
                  type="button"
                  className={`route-card ${selected ? 'selected' : ''}`}
                  onClick={() => onSelectRoute(r)}
                >
                  <div className="route-card-media">
                    <img
                      className="route-card-img"
                      src={resolveRouteThumbnailUrl(r)}
                      alt={r.name}
                      loading="lazy"
                    />
                    <div className="route-card-scrim" aria-hidden="true" />
                    <span className="route-card-badge">
                      {r.isCustomGpx ? 'Custom GPX' : cardTheme.label}
                    </span>
                    {selected && (
                      <span className="route-card-active-pill">
                        <Check size={13} /> Active
                      </span>
                    )}
                    {sparkline && (
                      <svg
                        className="route-card-sparkline"
                        viewBox="0 0 240 32"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        <defs>
                          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.48" />
                            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.04" />
                          </linearGradient>
                        </defs>
                        <path d={sparkline.areaPath} fill={`url(#${gradientId})`} />
                        <polyline
                          points={sparkline.linePoints}
                          fill="none"
                          stroke="#7dd3fc"
                          strokeWidth="1.8"
                          strokeLinejoin="round"
                          strokeLinecap="round"
                        />
                      </svg>
                    )}
                  </div>
                  <div className="route-card-body">
                    <div className="route-card-title">{r.name}</div>
                    <div className="route-card-sub">{r.subtitle}</div>
                    <div className="route-card-stats mono">
                      <span>{formatDistance(r.distanceM, unitSystem, 1)}</span>
                      <span>•</span>
                      <span>+{formatElevation(r.elevationGainM, unitSystem)}</span>
                      <span>•</span>
                      <span>max {r.maxGradePct}%</span>
                      {r.segments.length > 0 && (
                        <>
                          <span>•</span>
                          <span>
                            {r.segments.length} {r.segments.length === 1 ? 'seg' : 'segs'}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="modal-section">
          <h3>
            <Film size={16} /> Playback Source
          </h3>

          <div className="source-block">
            <div className="source-block-title">
              <Globe size={15} /> Linked 3D Scenic World (Three.js WebGL · real shadows)
            </div>
            <div className="theme-pills">
              <button
                type="button"
                className={`theme-pill ${videoSource.kind === 'procedural' ? 'active' : ''}`}
                onClick={() =>
                  selectedRoute &&
                  onSelectVideoSource({ kind: 'procedural', theme: selectedRoute.theme })
                }
              >
                <strong>{linkedTheme.label}</strong>
                <span>
                  {selectedRoute
                    ? `Linked to ${selectedRoute.name} · ${linkedTheme.desc}`
                    : linkedTheme.desc}
                </span>
              </button>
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
            <p className="muted-tip compact-top">
              YouTube videos play at standard 1.0× speed with official player controls active.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
