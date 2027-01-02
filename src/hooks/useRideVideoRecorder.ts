import { useCallback, useEffect, useRef, useState } from 'react';
import type { RideVideoClip, UnitSystem, VideoSourceConfig } from '../types/ride';
import { drawRideOverlayFrame } from '../services/rideScreenshots';
import {
  MAX_RIDE_CLIPS,
  MAX_RIDE_CLIP_SEC,
  RIDE_CLIP_FPS,
  RIDE_CLIP_HEIGHT,
  RIDE_CLIP_WIDTH,
  createWebCodecsMp4Session,
  pickSupportedVideoMimeType,
  shouldAutoStopRecordingForSource,
  type WebCodecsMp4Session,
} from '../services/rideVideoRecorder';

const MAX_CFR_FRAMES = MAX_RIDE_CLIP_SEC * RIDE_CLIP_FPS;

interface UseRideVideoRecorderOptions {
  routeName: string;
  elapsedSec: number;
  distanceM: number;
  powerW: number;
  speedKmh: number;
  cadenceRpm: number;
  unitSystem: UnitSystem;
  sourceKind: VideoSourceConfig['kind'];
  onNotify?: (title: string, subtitle: string, type?: 'info' | 'pb' | 'segment') => void;
}

export function useRideVideoRecorder(opts: UseRideVideoRecorderOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [clips, setClips] = useState<RideVideoClip[]>([]);

  const optsRef = useRef(opts);
  optsRef.current = opts;
  const isRecordingRef = useRef(false);
  const startingRef = useRef(false);
  const encodingRef = useRef(false);
  const abortRequestedRef = useRef(false);
  const lastReportedSecRef = useRef(0);
  const clipsRef = useRef<RideVideoClip[]>(clips);
  clipsRef.current = clips;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const webCodecsSessionRef = useRef<WebCodecsMp4Session | null>(null);
  const encodedFrameCountRef = useRef(0);
  const hasDrawnFrameRef = useRef(false);
  const startPerfMsRef = useRef(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const lastDrawMsRef = useRef(0);
  const startWallMsRef = useRef(0);
  const startElapsedSecRef = useRef(0);
  const chosenFormatRef = useRef<{ mimeType: string; extension: 'mp4' | 'webm' } | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopPromiseRef = useRef<Promise<RideVideoClip | null> | null>(null);
  const resolveStopRef = useRef<((clip: RideVideoClip | null) => void) | null>(null);

  const clearTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const appendSavedClip = useCallback(
    (blob: Blob, mimeType: string, extension: 'mp4' | 'webm', durSec: number): RideVideoClip | null => {
      if (blob.size <= 0) {
        optsRef.current.onNotify?.('Clip Empty', 'No video frames were recorded.', 'info');
        return null;
      }
      const objectUrl = URL.createObjectURL(blob);
      const savedClip: RideVideoClip = {
        id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        capturedAtIso: new Date().toISOString(),
        startElapsedSec: startElapsedSecRef.current,
        durationSec: durSec,
        label: 'Ride Clip',
        mimeType,
        extension,
        sizeBytes: blob.size,
        objectUrl,
      };
      const combined = [...clipsRef.current, savedClip];
      while (combined.length > MAX_RIDE_CLIPS) {
        const evicted = combined.shift();
        if (evicted) URL.revokeObjectURL(evicted.objectUrl);
      }
      clipsRef.current = combined;
      setClips(combined);
      optsRef.current.onNotify?.(
        'Video Clip Saved',
        `${durSec}s .${extension} ready in Ride Summary`,
        'pb',
      );
      return savedClip;
    },
    [],
  );

  const pumpCfrFrames = useCallback(() => {
    if (encodingRef.current) return;
    const session = webCodecsSessionRef.current;
    const canvas = canvasRef.current;
    if (!isRecordingRef.current || !session || !canvas) return;

    const elapsedMs = performance.now() - startPerfMsRef.current;
    // Wait up to 250ms for first live stage frame; after that encode seeded/last canvas frame
    if (!hasDrawnFrameRef.current && elapsedMs < 250) return;

    const targetFrames = Math.min(
      MAX_CFR_FRAMES,
      Math.floor((elapsedMs * RIDE_CLIP_FPS) / 1000) + 1,
    );
    if (encodedFrameCountRef.current < targetFrames) {
      encodingRef.current = true;
      try {
        const ok = session.encodeCanvasFrame(canvas, encodedFrameCountRef.current);
        if (ok) {
          encodedFrameCountRef.current += 1;
        }
      } finally {
        encodingRef.current = false;
      }
    }
  }, []);

  const onStageFrame = useCallback(
    (source: HTMLCanvasElement | HTMLVideoElement) => {
      if (!isRecordingRef.current || optsRef.current.sourceKind === 'youtube') return;
      const now = performance.now();
      if (now - lastDrawMsRef.current < 28) return;
      const canvas = canvasRef.current;
      const ctx = ctxRef.current;
      if (!canvas || !ctx) return;

      const live = optsRef.current;
      const ok = drawRideOverlayFrame(ctx, source, canvas.width, canvas.height, {
        routeName: live.routeName,
        elapsedSec: live.elapsedSec,
        distanceM: live.distanceM,
        powerW: live.powerW,
        speedKmh: live.speedKmh,
        cadenceRpm: live.cadenceRpm,
        unitSystem: live.unitSystem,
        label: 'Ride Clip',
      });
      if (ok) {
        lastDrawMsRef.current = now;
        if (!hasDrawnFrameRef.current) {
          hasDrawnFrameRef.current = true;
          if (encodedFrameCountRef.current === 0) {
            startPerfMsRef.current = now;
          }
        }
        pumpCfrFrames();
      }
    },
    [pumpCfrFrames],
  );

  const stopRecording = useCallback((): Promise<RideVideoClip | null> => {
    if (startingRef.current) {
      abortRequestedRef.current = true;
      return Promise.resolve(null);
    }

    const wcSession = webCodecsSessionRef.current;
    if (wcSession) {
      if (stopPromiseRef.current) {
        return stopPromiseRef.current;
      }
      isRecordingRef.current = false;
      clearTimer();
      webCodecsSessionRef.current = null;
      const encodedFrames = encodedFrameCountRef.current;
      encodedFrameCountRef.current = 0;

      const p = wcSession
        .finalize(encodedFrames)
        .then((result) => {
          setIsRecording(false);
          setRecordingSec(0);
          lastReportedSecRef.current = 0;
          if (!result) {
            const detail = wcSession.getLastError();
            optsRef.current.onNotify?.(
              'Clip Failed',
              detail ? detail.slice(0, 80) : 'Unable to finalize MP4 video clip.',
              'info',
            );
            return null;
          }
          const finalFrames = Math.max(encodedFrames, wcSession.getMuxedFrames());
          const durSec = Math.max(
            1,
            Math.min(MAX_RIDE_CLIP_SEC, Math.round(finalFrames / RIDE_CLIP_FPS)),
          );
          return appendSavedClip(result.blob, 'video/mp4', 'mp4', durSec);
        })
        .finally(() => {
          stopPromiseRef.current = null;
          resolveStopRef.current = null;
        });

      stopPromiseRef.current = p;
      return p;
    }

    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      isRecordingRef.current = false;
      setIsRecording(false);
      setRecordingSec(0);
      clearTimer();
      return Promise.resolve(null);
    }
    if (stopPromiseRef.current) {
      return stopPromiseRef.current;
    }
    isRecordingRef.current = false;
    clearTimer();
    const p = new Promise<RideVideoClip | null>((resolve) => {
      resolveStopRef.current = resolve;
    });
    stopPromiseRef.current = p;
    try {
      recorder.stop();
    } catch {
      setIsRecording(false);
      setRecordingSec(0);
      stopPromiseRef.current = null;
      resolveStopRef.current = null;
      return Promise.resolve(null);
    }
    return p;
  }, [appendSavedClip]);

  const startRecording = useCallback(() => {
    if (isRecordingRef.current || startingRef.current) return;
    const live = optsRef.current;
    if (live.sourceKind === 'youtube') {
      live.onNotify?.(
        'Recording Unavailable',
        'Switch to the Linked 3D World to record ride clips.',
        'info',
      );
      return;
    }
    if (typeof document === 'undefined') {
      live.onNotify?.(
        'Recording Unsupported',
        'Video capture is unavailable in this environment.',
        'info',
      );
      return;
    }

    let canvas = canvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.width = RIDE_CLIP_WIDTH;
      canvas.height = RIDE_CLIP_HEIGHT;
      canvasRef.current = canvas;
      ctxRef.current = canvas.getContext('2d');
    }
    const ctx = ctxRef.current;
    if (!ctx) {
      live.onNotify?.(
        'Recording Unsupported',
        'Canvas video capture is unavailable in this browser.',
        'info',
      );
      return;
    }

    // Seed background once so initial frame is clean even before first stage callback
    ctx.fillStyle = '#070b12';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    startingRef.current = true;
    abortRequestedRef.current = false;

    void (async () => {
      const wcSession = await createWebCodecsMp4Session({
        width: RIDE_CLIP_WIDTH,
        height: RIDE_CLIP_HEIGHT,
        fps: RIDE_CLIP_FPS,
      });

      if (abortRequestedRef.current || optsRef.current.sourceKind === 'youtube') {
        wcSession?.abort();
        startingRef.current = false;
        return;
      }

      startingRef.current = false;
      const currentLive = optsRef.current;

      if (wcSession) {
        webCodecsSessionRef.current = wcSession;
        encodedFrameCountRef.current = 0;
        hasDrawnFrameRef.current = false;
        lastDrawMsRef.current = 0;
        lastReportedSecRef.current = 0;
        startPerfMsRef.current = performance.now();
        startWallMsRef.current = Date.now();
        startElapsedSecRef.current = currentLive.elapsedSec;
        isRecordingRef.current = true;
        setIsRecording(true);
        setRecordingSec(0);

        currentLive.onNotify?.(
          'Recording Started',
          `Auto-stops at ${MAX_RIDE_CLIP_SEC}s`,
          'info',
        );

        clearTimer();
        timerRef.current = setInterval(() => {
          const activeSession = webCodecsSessionRef.current;
          if (!activeSession || !isRecordingRef.current) {
            clearTimer();
            return;
          }
          if (activeSession.hasFatalError()) {
            void stopRecording();
            return;
          }
          pumpCfrFrames();
          const elapsedMs = performance.now() - startPerfMsRef.current;
          const elapsedSec = Math.min(MAX_RIDE_CLIP_SEC, Math.floor(elapsedMs / 1000));
          if (elapsedSec !== lastReportedSecRef.current) {
            lastReportedSecRef.current = elapsedSec;
            setRecordingSec(elapsedSec);
          }
          if (
            encodedFrameCountRef.current >= MAX_CFR_FRAMES ||
            elapsedMs >= MAX_RIDE_CLIP_SEC * 1000
          ) {
            void stopRecording();
          }
        }, 33);
        return;
      }

      // Fallback to MediaRecorder when WebCodecs H.264 is unavailable
      if (typeof MediaRecorder === 'undefined' || typeof canvas!.captureStream !== 'function') {
        currentLive.onNotify?.(
          'Recording Unsupported',
          'This browser does not support WebCodecs or MediaRecorder video capture.',
          'info',
        );
        return;
      }

      const format = pickSupportedVideoMimeType();
      if (!format) {
        currentLive.onNotify?.(
          'Recording Unsupported',
          'No supported MP4/WebM codec found in this browser.',
          'info',
        );
        return;
      }

      let stream: MediaStream;
      let recorder: MediaRecorder;
      try {
        stream = canvas!.captureStream(RIDE_CLIP_FPS);
        recorder = new MediaRecorder(stream, {
          mimeType: format.mimeType,
          videoBitsPerSecond: 3_000_000,
        });
      } catch {
        currentLive.onNotify?.(
          'Recording Failed',
          'Unable to start video recorder with this codec.',
          'info',
        );
        return;
      }

      chunksRef.current = [];
      chosenFormatRef.current = format;
      streamRef.current = stream;
      recorderRef.current = recorder;
      lastDrawMsRef.current = 0;
      lastReportedSecRef.current = 0;
      startPerfMsRef.current = performance.now();
      startWallMsRef.current = Date.now();
      startElapsedSecRef.current = currentLive.elapsedSec;
      isRecordingRef.current = true;
      setIsRecording(true);
      setRecordingSec(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onerror = () => {
        void stopRecording();
      };

      recorder.onstop = () => {
        isRecordingRef.current = false;
        clearTimer();
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        recorderRef.current = null;

        const durSec = Math.max(
          1,
          Math.min(
            MAX_RIDE_CLIP_SEC,
            Math.round((performance.now() - startPerfMsRef.current) / 1000),
          ),
        );
        const fmt = chosenFormatRef.current ?? format;
        const blob = new Blob(chunksRef.current, { type: fmt.mimeType });
        chunksRef.current = [];
        setIsRecording(false);
        setRecordingSec(0);
        lastReportedSecRef.current = 0;

        const savedClip = appendSavedClip(blob, fmt.mimeType, fmt.extension, durSec);
        const resolve = resolveStopRef.current;
        resolveStopRef.current = null;
        stopPromiseRef.current = null;
        resolve?.(savedClip);
      };

      recorder.start(500);
      currentLive.onNotify?.(
        'Recording Started',
        `Auto-stops at ${MAX_RIDE_CLIP_SEC}s`,
        'info',
      );

      clearTimer();
      timerRef.current = setInterval(() => {
        const elapsedMs = performance.now() - startPerfMsRef.current;
        const elapsedSec = Math.min(MAX_RIDE_CLIP_SEC, Math.floor(elapsedMs / 1000));
        if (elapsedSec !== lastReportedSecRef.current) {
          lastReportedSecRef.current = elapsedSec;
          setRecordingSec(elapsedSec);
        }
        if (elapsedMs >= MAX_RIDE_CLIP_SEC * 1000) {
          void stopRecording();
        }
      }, 250);
    })();
  }, [appendSavedClip, pumpCfrFrames, stopRecording]);

  // Auto-stop any active or starting clip recording immediately when switching to YouTube
  useEffect(() => {
    if (shouldAutoStopRecordingForSource(opts.sourceKind, isRecordingRef.current, startingRef.current)) {
      void stopRecording();
    }
  }, [opts.sourceKind, stopRecording]);

  const toggleRecording = useCallback(() => {
    // Ignore duplicate clicks while WebCodecs encoder is initializing so startup is never aborted
    if (startingRef.current) return;
    if (isRecordingRef.current) {
      void stopRecording();
    } else {
      startRecording();
    }
  }, [startRecording, stopRecording]);

  const clearClips = useCallback(() => {
    clipsRef.current.forEach((c) => URL.revokeObjectURL(c.objectUrl));
    clipsRef.current = [];
    setClips([]);
  }, []);

  useEffect(() => {
    return () => {
      clearTimer();
      abortRequestedRef.current = true;
      isRecordingRef.current = false;
      if (webCodecsSessionRef.current) {
        webCodecsSessionRef.current.abort();
        webCodecsSessionRef.current = null;
      }
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          recorderRef.current.stop();
        }
      } catch {
        // ignore teardown errors
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      clipsRef.current.forEach((c) => URL.revokeObjectURL(c.objectUrl));
    };
  }, []);

  return {
    isRecording,
    recordingSec,
    clips,
    onStageFrame,
    startRecording,
    stopRecording,
    toggleRecording,
    clearClips,
  };
}
