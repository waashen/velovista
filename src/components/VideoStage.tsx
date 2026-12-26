import { useEffect, useRef, useState } from 'react';
import type {
  CameraViewMode,
  GhostVisualStyle,
  RouteDefinition,
  VideoSourceConfig,
} from '../types/ride';
import { quantizeYouTubeRate } from '../services/physicsEngine';
import { ThreeRoadStage } from './ThreeRoadStage';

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
  customModelUrl: string | null;
  isPaused: boolean;
  isMuted: boolean;
  volume: number;
  onFallbackToProcedural?: () => void;
}

export function VideoStage({
  source,
  route,
  distanceM,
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
  customModelUrl,
  isPaused,
  isMuted,
  volume,
  onFallbackToProcedural,
}: VideoStageProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastRateAppliedRef = useRef<number>(1);
  const lastRateTimeRef = useRef<number>(0);

  const ytMountRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef<boolean>(false);
  const lastYtRateRef = useRef<number>(1);
  const lastYtTimeRef = useRef<number>(0);
  const [ytError, setYtError] = useState<string | null>(null);

  // Sync local <video> mute & volume
  useEffect(() => {
    if (source.kind !== 'local' || !videoRef.current) return;
    videoRef.current.muted = isMuted;
    videoRef.current.volume = Math.max(0, Math.min(1, volume / 100));
  }, [source.kind, isMuted, volume]);

  // Local <video> playbackRate throttling (200ms interval, 0.03 deadband)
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

    const now = performance.now();
    if (
      now - lastRateTimeRef.current >= 200 &&
      Math.abs(playbackRate - lastRateAppliedRef.current) >= 0.03
    ) {
      vid.playbackRate = Math.max(0.2, Math.min(2.5, playbackRate));
      lastRateAppliedRef.current = playbackRate;
      lastRateTimeRef.current = now;
    }

    if (vid.paused) {
      vid.play().catch(() => {
        // autoplay may require user click
      });
    }
  }, [source.kind, playbackRate, isPaused]);

  // YouTube IFrame API loader & lifecycle
  useEffect(() => {
    if (source.kind !== 'youtube') return;
    setYtError(null);
    let cancelled = false;

    const initPlayer = () => {
      if (cancelled || !ytMountRef.current || !window.YT?.Player) return;
      ytReadyRef.current = false;
      try {
        ytPlayerRef.current?.destroy();
      } catch {
        // ignore
      }
      // Fresh child element so YouTube replacing it with an iframe never conflicts with React
      ytMountRef.current.innerHTML = '';
      const playerEl = document.createElement('div');
      ytMountRef.current.appendChild(playerEl);

      ytPlayerRef.current = new window.YT.Player(playerEl, {
        videoId: source.videoId,
        playerVars: {
          autoplay: 1,
          controls: 0,
          mute: isMuted ? 1 : 0,
          loop: 1,
          playlist: source.videoId,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
        },
        events: {
          onReady: (e) => {
            ytReadyRef.current = true;
            try {
              e.target.setVolume(volume);
              if (isMuted) e.target.mute();
              else e.target.unMute();
            } catch {
              // ignore
            }
            if (!isPaused && playbackRate > 0) {
              e.target.playVideo();
            } else {
              e.target.pauseVideo();
            }
          },
          onError: () => {
            setYtError(
              'YouTube stream unavailable or embedding disabled. You can switch to the 3D Scenic Road or load a local MP4 file.',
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
      ytReadyRef.current = false;
      try {
        ytPlayerRef.current?.destroy();
      } catch {
        // ignore
      }
      ytPlayerRef.current = null;
    };
  }, [source.kind, source.kind === 'youtube' ? source.videoId : '']);

  // Sync YouTube mute & volume immediately when changed
  useEffect(() => {
    if (source.kind !== 'youtube' || !ytPlayerRef.current || !ytReadyRef.current) return;
    try {
      ytPlayerRef.current.setVolume(volume);
      if (isMuted) ytPlayerRef.current.mute();
      else ytPlayerRef.current.unMute();
    } catch {
      // ignore if player tearing down
    }
  }, [source.kind, isMuted, volume]);

  // YouTube quantized playbackRate sync (800ms throttle)
  useEffect(() => {
    if (source.kind !== 'youtube' || !ytPlayerRef.current || !ytReadyRef.current) return;
    try {
      if (isPaused || playbackRate <= 0) {
        ytPlayerRef.current.pauseVideo();
        return;
      }
      ytPlayerRef.current.playVideo();
      if (!isMuted) {
        ytPlayerRef.current.setVolume(volume);
        ytPlayerRef.current.unMute();
      }
      const now = performance.now();
      const quantized = quantizeYouTubeRate(playbackRate);
      if (now - lastYtTimeRef.current >= 800 && quantized !== lastYtRateRef.current) {
        ytPlayerRef.current.setPlaybackRate(quantized);
        lastYtRateRef.current = quantized;
        lastYtTimeRef.current = now;
      }
    } catch {
      // Player not ready yet
    }
  }, [source.kind, playbackRate, isPaused, isMuted, volume]);

  return (
    <div className="video-stage">
      {source.kind === 'procedural' && (
        <ThreeRoadStage
          route={route}
          theme={source.theme}
          distanceM={distanceM}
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
          customModelUrl={customModelUrl}
          isPaused={isPaused}
        />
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
