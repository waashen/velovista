import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Film,
  FolderOpen,
  Globe,
  Mountain,
  Upload,
  X,
  Youtube,
  Zap,
} from 'lucide-react';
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
  summarizeRouteSegments,
} from '../../data/presets';
import { extractYouTubeVideoId } from '../../services/videoSync';
import { parseGpxToRoute } from '../../services/routeEngine';
import { formatDistance, formatElevation, formatShortDistance } from '../../utils/units';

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

type RouteCardPage = 'overview' | 'profile';
type PlaybackOption = 'world' | 'video';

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
  const [cardPages, setCardPages] = useState<Record<string, RouteCardPage>>({});
  const [hoveredSegId, setHoveredSegId] = useState<string | null>(null);
  const [playbackOption, setPlaybackOption] = useState<PlaybackOption>(
    videoSource.kind === 'procedural' ? 'world' : 'video',
  );
  const gpxFileRef = useRef<HTMLInputElement | null>(null);
  const videoFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setPlaybackOption(videoSource.kind === 'procedural' ? 'world' : 'video');
  }, [videoSource.kind]);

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
    } finally {
      e.target.value = '';
    }
  };

  const handleSelectWorld = () => {
    setErrorMsg(null);
    setPlaybackOption('world');
    if (selectedRoute) {
      onSelectVideoSource({ kind: 'procedural', theme: selectedRoute.theme });
    }
  };

  const handleUseYouTube = () => {
    const id = extractYouTubeVideoId(ytInput);
    if (!id) {
      setErrorMsg('Please paste a valid YouTube URL (watch?v=, youtu.be/, live/, or video ID).');
      return;
    }
    setErrorMsg(null);
    setPlaybackOption('video');
    onSelectVideoSource({ kind: 'youtube', videoId: id, title: 'Custom YouTube POV' });
    onClose();
  };

  const handleLoadLocalVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setPlaybackOption('video');
    const objectUrl = URL.createObjectURL(file);
    onSelectVideoSource({ kind: 'local', objectUrl, fileName: file.name });
    e.target.value = '';
    onClose();
  };

  const themeMeta: Record<ScenicTheme, { label: string; desc: string }> = {
    alpine: { label: 'Alpine Sunrise', desc: 'Snow peaks, spruce & larch' },
    coastal: { label: 'Pacific Sunset', desc: 'Monterey cypress, cliffs & sage' },
    kyoto: { label: 'Kyoto Bamboo', desc: 'Moso bamboo, maples & cedar' },
  };
  const linkedTheme = selectedRoute ? themeMeta[selectedRoute.theme] : themeMeta.alpine;

  const isWorldActive = playbackOption === 'world';
  const isVideoActive = playbackOption === 'video';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel wide glass-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>Routes &amp; Playback Source</h2>
            <p className="modal-sub">
              Choose a curated route or custom .GPX profile, then pick its 3D world or video
              playback source.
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
              <Mountain size={16} /> 1. Select Route (drives trainer resistance)
            </h3>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => gpxFileRef.current?.click()}
            >
              <Upload size={14} /> Upload Custom .GPX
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
              const isCustom = Boolean(r.isCustomGpx);
              const page: RouteCardPage = isCustom ? 'overview' : (cardPages[r.id] ?? 'overview');
              const thumbUrl = resolveRouteThumbnailUrl(r);
              const cardTheme = themeMeta[r.theme];
              const profile = !isCustom ? buildRouteSparklinePoints(r.points, 320, 76) : null;
              const segments = !isCustom ? summarizeRouteSegments(r) : [];
              const gradientId = `route-prof-${r.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;

              const handleSelectCard = () => onSelectRoute(r);
              const handleCardKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectRoute(r);
                }
              };

              return (
                <div
                  key={r.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={selected}
                  className={`route-card ${selected ? 'selected' : ''} ${isCustom ? 'custom-gpx' : ''} ${
                    page === 'profile' ? 'page-profile' : 'page-overview'
                  }`}
                  onClick={handleSelectCard}
                  onKeyDown={handleCardKeyDown}
                >
                  {!isCustom && page === 'overview' && thumbUrl && (
                    <>
                      <img
                        className="route-card-bg-img"
                        src={thumbUrl}
                        alt=""
                        aria-hidden="true"
                        loading="lazy"
                      />
                      <div className="route-card-bg-scrim" aria-hidden="true" />
                    </>
                  )}

                  <div className="route-card-content">
                    <div className="route-card-topbar">
                      <span className={`route-card-badge ${selected ? 'is-selected' : ''}`}>
                        {selected ? (
                          <>
                            <Check size={12} /> Selected
                          </>
                        ) : isCustom ? (
                          'Custom GPX'
                        ) : (
                          cardTheme.label
                        )}
                      </span>

                      {!isCustom && (
                        <div
                          className="route-page-tabs"
                          role="tablist"
                          aria-label={`${r.name} card pages`}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            role="tab"
                            aria-selected={page === 'overview'}
                            className={`route-page-tab ${page === 'overview' ? 'active' : ''}`}
                            onClick={() =>
                              setCardPages((prev) => ({ ...prev, [r.id]: 'overview' }))
                            }
                          >
                            Overview
                          </button>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={page === 'profile'}
                            className={`route-page-tab ${page === 'profile' ? 'active' : ''}`}
                            onClick={() =>
                              setCardPages((prev) => ({ ...prev, [r.id]: 'profile' }))
                            }
                          >
                            Profile
                          </button>
                        </div>
                      )}
                    </div>

                    {page === 'overview' ? (
                      <div className="route-overview-body">
                        <div className="route-card-title">{r.name}</div>
                        <div className="route-card-sub">{r.subtitle}</div>
                        <div className="route-overview-metrics mono">
                          <div className="route-metric-item">
                            <span className="route-metric-label">Distance</span>
                            <strong>{formatDistance(r.distanceM, unitSystem, 1)}</strong>
                          </div>
                          <div className="route-metric-item">
                            <span className="route-metric-label">Total Climb</span>
                            <strong>+{formatElevation(r.elevationGainM, unitSystem)}</strong>
                          </div>
                          <div className="route-metric-item">
                            <span className="route-metric-label">Max Grade</span>
                            <strong>{r.maxGradePct}%</strong>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="route-profile-body">
                        <div className="route-profile-head">
                          <span className="route-card-title compact">{r.name}</span>
                          {profile && (
                            <span className="route-profile-range mono">
                              {formatElevation(profile.minEle, unitSystem)} →{' '}
                              {formatElevation(profile.maxEle, unitSystem)}
                            </span>
                          )}
                        </div>

                        {profile && (
                          <svg
                            className="route-profile-chart"
                            viewBox="0 0 320 76"
                            preserveAspectRatio="none"
                            aria-label={`${r.name} elevation profile with highlighted segments`}
                          >
                            <defs>
                              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.42" />
                                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.04" />
                              </linearGradient>
                            </defs>

                            {segments.map((seg) => {
                              const x = seg.startFrac * 320;
                              const w = Math.max(5, (seg.endFrac - seg.startFrac) * 320);
                              const isHovered = hoveredSegId === seg.id;
                              const baseColor = seg.type === 'kom' ? '#f59e0b' : '#10b981';
                              return (
                                <g key={seg.id}>
                                  <rect
                                    x={x}
                                    y={0}
                                    width={w}
                                    height={76}
                                    fill={baseColor}
                                    fillOpacity={isHovered ? 0.34 : 0.16}
                                  />
                                  <rect
                                    x={x}
                                    y={0}
                                    width={w}
                                    height={3}
                                    fill={baseColor}
                                    fillOpacity={isHovered ? 1 : 0.85}
                                  />
                                </g>
                              );
                            })}

                            <path d={profile.areaPath} fill={`url(#${gradientId})`} />
                            <polyline
                              points={profile.linePoints}
                              fill="none"
                              stroke="#7dd3fc"
                              strokeWidth="2"
                              strokeLinejoin="round"
                              strokeLinecap="round"
                            />
                          </svg>
                        )}

                        <div
                          className="route-segment-list"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {segments.length > 0 ? (
                            segments.map((seg) => {
                              const isHovered = hoveredSegId === seg.id;
                              const lenLabel =
                                seg.lengthM < 1000 && unitSystem === 'metric'
                                  ? formatShortDistance(seg.lengthM, unitSystem)
                                  : formatDistance(seg.lengthM, unitSystem, 1);
                              return (
                                <div
                                  key={seg.id}
                                  className={`route-segment-row ${seg.type} ${
                                    isHovered ? 'highlighted' : ''
                                  }`}
                                  onMouseEnter={() => setHoveredSegId(seg.id)}
                                  onMouseLeave={() => setHoveredSegId(null)}
                                >
                                  <span className={`route-seg-pill ${seg.type}`}>
                                    {seg.type === 'sprint' ? (
                                      <Zap size={10} />
                                    ) : (
                                      <Mountain size={10} />
                                    )}
                                    {seg.badgeLabel}
                                  </span>
                                  <span className="route-seg-name">{seg.name}</span>
                                  <span className="route-seg-stats mono">
                                    {lenLabel} · {seg.avgGradePct >= 0 ? '+' : ''}
                                    {seg.avgGradePct}%
                                  </span>
                                </div>
                              );
                            })
                          ) : (
                            <div className="route-seg-empty">
                              No highlighted segments on this route.
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="modal-section">
          <h3>
            <Film size={16} /> 2. Playback Source
          </h3>

          <div className="playback-checkpoints">
            {/* Checkpoint 1: Assigned 3D Scenic World */}
            <button
              type="button"
              role="radio"
              aria-checked={isWorldActive}
              className={`playback-checkpoint ${isWorldActive ? 'active' : ''}`}
              onClick={handleSelectWorld}
            >
              <span className={`checkpoint-indicator ${isWorldActive ? 'checked' : ''}`}>
                {isWorldActive && <Check size={12} />}
              </span>
              <div className="playback-checkpoint-body">
                <div className="playback-checkpoint-title">
                  <Globe size={15} /> Assigned 3D Scenic World — {linkedTheme.label}
                </div>
                <span className="playback-checkpoint-sub">
                  {selectedRoute
                    ? `Linked to ${selectedRoute.name} · ${linkedTheme.desc}`
                    : linkedTheme.desc}
                </span>
              </div>
            </button>

            {/* Checkpoint 2: YouTube Video or Local MP4 File */}
            <div
              role="radio"
              tabIndex={0}
              aria-checked={isVideoActive}
              className={`playback-checkpoint expandable ${isVideoActive ? 'active' : ''}`}
              onClick={() => setPlaybackOption('video')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setPlaybackOption('video');
                }
              }}
            >
              <span className={`checkpoint-indicator ${isVideoActive ? 'checked' : ''}`}>
                {isVideoActive && <Check size={12} />}
              </span>
              <div className="playback-checkpoint-body">
                <div className="playback-checkpoint-title-row">
                  <div className="playback-checkpoint-title">
                    <Youtube size={15} /> YouTube Video or Local MP4 File
                  </div>
                  {videoSource.kind === 'youtube' && (
                    <span className="playback-active-tag">
                      YouTube: {videoSource.title ?? videoSource.videoId}
                    </span>
                  )}
                  {videoSource.kind === 'local' && (
                    <span className="playback-active-tag">
                      Local: {videoSource.fileName}
                    </span>
                  )}
                </div>
                <span className="playback-checkpoint-sub">
                  Official clickable 1.0× YouTube playback or your own local MP4 / MOV / WebM file.
                </span>

                <div
                  className="playback-video-controls"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <div className="inline-row">
                    <input
                      type="text"
                      className="text-input"
                      placeholder="Paste YouTube URL (e.g. https://www.youtube.com/watch?v=...)"
                      value={ytInput}
                      onFocus={() => setPlaybackOption('video')}
                      onChange={(e) => {
                        setPlaybackOption('video');
                        setYtInput(e.target.value);
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleUseYouTube}
                    >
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
                            setPlaybackOption('video');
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

                  <div className="playback-local-row">
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => {
                        setPlaybackOption('video');
                        videoFileRef.current?.click();
                      }}
                    >
                      <FolderOpen size={14} /> Choose Local MP4 / MOV File
                    </button>
                    <input
                      ref={videoFileRef}
                      type="file"
                      accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                      hidden
                      onChange={handleLoadLocalVideo}
                    />
                    <span className="muted-tip">
                      {videoSource.kind === 'local'
                        ? `Playing: ${videoSource.fileName}`
                        : 'Plays offline at 1.0× speed right in your browser.'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
