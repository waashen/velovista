import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import type {
  CameraViewMode,
  GhostVisualStyle,
  GraphicsQuality,
  LodAggressiveness,
  RiderLoadout,
  RouteDefinition,
  ShadowSoftness,
  VideoSourceConfig,
} from '../types/ride';
import { quantizeYouTubeRate } from '../services/videoSync';

const ThreeRoadStage = lazy(() => import('./ThreeRoadStage'));

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayerInstance }) => void;
            onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
            onError?: (e: { data: number }) => void;
          };
        },
      ) => YTPlayerInstance;
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  playVideo(): void;
  pauseVideo(): void;
  setPlaybackRate(rate: number): void;
  seekTo?(seconds: number, allowSeekAhead?: boolean): void;
  mute(): void;
  unMute(): void;
  isMuted(): boolean;
  setVolume(volume: number): void;
  getPlayerState?(): number;
  destroy(): void;
}

interface VideoStageProps {
  source: VideoSourceConfig;
  route: RouteDefinition;
  distanceM: number;
  uTurnCount?: number;
  speedKmh: number;
  powerW: number;
  cadenceRpm: number;
  ftpWatts: number;
  playbackRate: number;
  ghostDistanceM: number;
  ghostSpeedKmh: number;
  ghostWatts: number;
  ghostEnabled: boolean;
  ghostStyle: GhostVisualStyle;
  isDrafting: boolean;
  cameraMode: CameraViewMode;
  graphicsQuality?: GraphicsQuality;
  lodAggressiveness?: LodAggressiveness;
  shadowSoftness?: ShadowSoftness;
  customModelUrl: string | null;
  loadout: RiderLoadout;
  isPaused: boolean;
  isMuted: boolean;
  volume: number;
  suspended?: boolean;
  onFallbackToProcedural?: () => void;
  onRegisterCapture?: (fn: (() => HTMLCanvasElement | HTMLVideoElement | null) | null) => void;
  onStageFrame?: (source: HTMLCanvasElement | HTMLVideoElement) => void;
  isRecordingVideo?: boolean;
}

export function VideoStage({
  source,
  route,
  distanceM,
  uTurnCount,
  speedKmh,
  powerW,
  cadenceRpm,
  ftpWatts,
  playbackRate,
  ghostDistanceM,
  ghostSpeedKmh,
  ghostWatts,
  ghostEnabled,
  ghostStyle,
  isDrafting,
  cameraMode,
  graphicsQuality,
  lodAggressiveness,
  shadowSoftness,
  customModelUrl,
  loadout,
  isPaused,
  isMuted,
  volume,
  suspended,
  onFallbackToProcedural,
  onRegisterCapture,
  onStageFrame,
  isRecordingVideo,
}: VideoStageProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastRateAppliedRef = useRef<number>(1);
  const lastRateTimeRef = useRef<number>(0);

  const ytMountRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const [ytReady, setYtReady] = useState<boolean>(false);
  const lastYtRateRef = useRef<number>(1);
  const lastYtTimeRef = useRef<number>(0);
  const [ytError, setYtError] = useState<string | null>(null);

  // Keep latest playback/audio props accessible to YT.Player event callbacks without stale closures
  const livePropsRef = useRef({ isPaused, playbackRate, isMuted, volume });
  livePropsRef.current = { isPaused, playbackRate, isMuted, volume };

  // Pump local <video> frames into recorder while recording is active
  useEffect(() => {
    if (source.kind !== 'local' || !isRecordingVideo || !onStageFrame) return;
    let raf = 0;
    const pump = () => {
      const vid = videoRef.current;
      if (vid && vid.readyState >= 2) {
        onStageFrame(vid);
      }
      raf = requestAnimationFrame(pump);
    };
    raf = requestAnimationFrame(pump);
    return () => cancelAnimationFrame(raf);
  }, [source.kind, isRecordingVideo, onStageFrame]);

  const activeYoutubeId = source.kind === 'youtube' ? source.videoId : '';

  // Register screenshot capture provider for local video or clear for YouTube
  useEffect(() => {
    if (!onRegisterCapture) return;
    if (source.kind === 'local') {
      onRegisterCapture(() => {
        const vid = videoRef.current;
        if (!vid || vid.readyState < 2) return null;
        return vid;
      });
      return () => onRegisterCapture(null);
    }
    if (source.kind === 'youtube') {
      onRegisterCapture(null);
    }
    return undefined;
  }, [source.kind, onRegisterCapture]);

  // Sync local <video> mute & volume
  useEffect(() => {
    if (source.kind !== 'local' || !videoRef.current) return;
    videoRef.current.muted = isMuted;
    videoRef.current.volume = Math.max(0, Math.min(1, volume / 100));
  }, [source.kind, isMuted, volume]);

  // Local <video> playbackRate throttling with trailing update (never drops constant 1.0x snap)
  useEffect(() => {
    if (source.kind !== 'local') return;
    const vid = videoRef.current;
    if (!vid) return;

    try {
      (vid as HTMLVideoElement & { preservesPitch?: boolean }).preservesPitch = true;
    } catch {
      // ignore unsupported
    }

    if (isPaused || playbackRate <= 0) {
      if (!vid.paused) vid.pause();
      return;
    }

    if (vid.paused) {
      vid.play().catch(() => {
        // autoplay may require user click
      });
    }

    const targetRate = Math.max(0.2, Math.min(2.5, playbackRate));
    if (Math.abs(targetRate - lastRateAppliedRef.current) < 0.03) {
      return;
    }

    const applyRate = () => {
      const clamped = Math.max(0.2, Math.min(2.5, livePropsRef.current.playbackRate));
      vid.playbackRate = clamped;
      lastRateAppliedRef.current = clamped;
      lastRateTimeRef.current = performance.now();
    };

    const elapsed = performance.now() - lastRateTimeRef.current;
    if (elapsed >= 200) {
      applyRate();
      return;
    }

    const timer = setTimeout(applyRate, 200 - elapsed);
    return () => clearTimeout(timer);
  }, [source.kind, playbackRate, isPaused]);

  // YouTube IFrame API loader & lifecycle
  useEffect(() => {
    if (source.kind !== 'youtube') {
      setYtReady(false);
      return;
    }
    setYtError(null);
    setYtReady(false);
    let cancelled = false;

    const initPlayer = () => {
      if (cancelled || !ytMountRef.current || !window.YT?.Player) return;
      try {
        ytPlayerRef.current?.destroy();
      } catch {
        // ignore
      }
      // Fresh child element so YouTube replacing it with an iframe never conflicts with React
      ytMountRef.current.innerHTML = '';
      const playerEl = document.createElement('div');
      ytMountRef.current.appendChild(playerEl);

      const initial = livePropsRef.current;
      const origin = typeof window !== 'undefined' ? window.location.origin : undefined;

      ytPlayerRef.current = new window.YT.Player(playerEl, {
        videoId: activeYoutubeId,
        playerVars: {
          autoplay: initial.isPaused ? 0 : 1,
          controls: 0,
          mute: initial.isMuted ? 1 : 0,
          loop: 1,
          playlist: activeYoutubeId,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          ...(origin && origin.startsWith('http') ? { origin } : {}),
        },
        events: {
          onReady: (e) => {
            if (cancelled) return;
            const live = livePropsRef.current;
            try {
              e.target.setVolume(live.volume);
              if (live.isMuted) e.target.mute();
              else e.target.unMute();
              const initialRate = quantizeYouTubeRate(live.playbackRate > 0 ? live.playbackRate : 1);
              e.target.setPlaybackRate(initialRate);
              lastYtRateRef.current = initialRate;
              lastYtTimeRef.current = performance.now();
              if (!live.isPaused && live.playbackRate > 0) {
                e.target.playVideo();
              }
            } catch {
              // ignore
            }
            setYtReady(true);
          },
          onStateChange: (e) => {
            if (cancelled) return;
            // YT.PlayerState.ENDED === 0: ensure seamless loop restart
            if (e.data === 0 && !livePropsRef.current.isPaused) {
              try {
                e.target.seekTo?.(0, true);
                e.target.playVideo();
              } catch {
                // ignore
              }
            }
          },
          onError: () => {
            if (cancelled) return;
            setYtError(
              'YouTube stream unavailable or embedding disabled. You can switch to the 3D Scenic Road, pick another preset, or load a local MP4 file.',
            );
          },
        },
      });
    };

    if (window.YT?.Player) {
      initPlayer();
    } else {
      const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
      if (!existing) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        document.body.appendChild(tag);
      }
      const prevCb = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prevCb?.();
        initPlayer();
      };
    }

    return () => {
      cancelled = true;
      setYtReady(false);
      try {
        ytPlayerRef.current?.destroy();
      } catch {
        // ignore
      }
      ytPlayerRef.current = null;
    };
  }, [source.kind, activeYoutubeId]);

  // Sync YouTube mute & volume immediately when changed
  useEffect(() => {
    if (source.kind !== 'youtube' || !ytPlayerRef.current || !ytReady) return;
    try {
      ytPlayerRef.current.setVolume(volume);
      if (isMuted) ytPlayerRef.current.mute();
      else ytPlayerRef.current.unMute();
    } catch {
      // ignore if player tearing down
    }
  }, [source.kind, ytReady, isMuted, volume]);

  // YouTube quantized playbackRate sync with trailing update (800ms throttle)
  useEffect(() => {
    if (source.kind !== 'youtube' || !ytPlayerRef.current || !ytReady) return;
    const player = ytPlayerRef.current;

    try {
      if (isPaused || playbackRate <= 0) {
        player.pauseVideo();
        return;
      }
      player.playVideo();
      if (!isMuted) {
        player.setVolume(volume);
        player.unMute();
      }
    } catch {
      return;
    }

    const quantized = quantizeYouTubeRate(playbackRate);
    if (quantized === lastYtRateRef.current) {
      return;
    }

    const applyYtRate = () => {
      try {
        const live = livePropsRef.current;
        if (live.isPaused || live.playbackRate <= 0) return;
        const nextQ = quantizeYouTubeRate(live.playbackRate);
        player.setPlaybackRate(nextQ);
        lastYtRateRef.current = nextQ;
        lastYtTimeRef.current = performance.now();
      } catch {
        // Player not ready or tearing down
      }
    };

    const elapsed = performance.now() - lastYtTimeRef.current;
    if (elapsed >= 800) {
      applyYtRate();
      return;
    }

    const timer = setTimeout(applyYtRate, 800 - elapsed);
    return () => clearTimeout(timer);
  }, [source.kind, ytReady, playbackRate, isPaused, isMuted, volume]);

  return (
    <div className="video-stage">
      {source.kind === 'procedural' && (
        <Suspense fallback={<div className="three-stage-wrap" />}>
          <ThreeRoadStage
            route={route}
            theme={source.theme}
            distanceM={distanceM}
            uTurnCount={uTurnCount}
            speedKmh={speedKmh}
            powerW={powerW}
            cadenceRpm={cadenceRpm}
            ftpWatts={ftpWatts}
            ghostDistanceM={ghostDistanceM}
            ghostSpeedKmh={ghostSpeedKmh}
            ghostWatts={ghostWatts}
            ghostEnabled={ghostEnabled}
            ghostStyle={ghostStyle}
            isDrafting={isDrafting}
            cameraMode={cameraMode}
            graphicsQuality={graphicsQuality}
            lodAggressiveness={lodAggressiveness}
            shadowSoftness={shadowSoftness}
            customModelUrl={customModelUrl}
            loadout={loadout}
            isPaused={isPaused}
            suspended={suspended}
            onRegisterCapture={onRegisterCapture}
            onStageFrame={onStageFrame}
          />
        </Suspense>
      )}

      {source.kind === 'local' && (
        <>
          <video
            ref={videoRef}
            src={source.objectUrl}
            className="local-video"
            muted={isMuted}
            loop
            playsInline
          />
          <div className="video-vignette" />
        </>
      )}

      {source.kind === 'youtube' && (
        <div className="youtube-stage">
          <div ref={ytMountRef} className="youtube-iframe-mount" />
          <div className="video-vignette" />
          {ytError && (
            <div className="yt-fallback-banner">
              <p>{ytError}</p>
              {onFallbackToProcedural && (
                <button className="btn btn-primary" onClick={onFallbackToProcedural}>
                  Switch to 3D Scenic Road
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {isPaused && (
        <div className="pause-ribbon">
          <span>PAUSED — PEDAL OR PRESS SPACE TO RIDE</span>
        </div>
      )}
    </div>
  );
}
