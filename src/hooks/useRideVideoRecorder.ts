import { useCallback, useEffect, useRef, useState } from 'react';
import type { RideVideoClip, UnitSystem, VideoSourceConfig } from '../types/ride';
import { drawRideOverlayFrame } from '../services/rideScreenshots';
import {
  MAX_RIDE_CLIPS,
  MAX_RIDE_CLIP_SEC,
  pickSupportedVideoMimeType,
} from '../services/rideVideoRecorder';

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
  const clipsRef = useRef<RideVideoClip[]>(clips);
  clipsRef.current = clips;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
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

  const onStageFrame = useCallback((source: HTMLCanvasElement | HTMLVideoElement) => {
    if (!isRecordingRef.current) return;
    const now = performance.now();
    if (now - lastDrawMsRef.current < 33) return;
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
    }
  }, []);

  const stopRecording = useCallback((): Promise<RideVideoClip | null> => {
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
  }, []);

  const startRecording = useCallback(() => {
    if (isRecordingRef.current) return;
    const live = optsRef.current;
    if (live.sourceKind === 'youtube') {
      live.onNotify?.(
        'Recording Unavailable',
        'Switch to 3D Scenic Road or local video to record ride clips.',
        'info',
      );
      return;
    }
    if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined') {
      live.onNotify?.(
        'Recording Unsupported',
        'This browser does not support MediaRecorder video capture.',
        'info',
      );
      return;
    }

    const format = pickSupportedVideoMimeType();
    if (!format) {
      live.onNotify?.(
        'Recording Unsupported',
        'No supported MP4/WebM codec found in this browser.',
        'info',
      );
      return;
    }

    let canvas = canvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      canvasRef.current = canvas;
      ctxRef.current = canvas.getContext('2d');
    }
    const ctx = ctxRef.current;
    if (!ctx || typeof canvas.captureStream !== 'function') {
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

    let stream: MediaStream;
    let recorder: MediaRecorder;
    try {
      stream = canvas.captureStream(30);
      recorder = new MediaRecorder(stream, {
        mimeType: format.mimeType,
        videoBitsPerSecond: 3_000_000,
      });
    } catch {
      live.onNotify?.(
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
    startWallMsRef.current = Date.now();
    startElapsedSecRef.current = live.elapsedSec;
    isRecordingRef.current = true;
    setIsRecording(true);
    setRecordingSec(0);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push(ev.data);
      }
    };

    recorder.onstop = () => {
      isRecordingRef.current = false;
      clearTimer();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      recorderRef.current = null;

      const durSec = Math.max(1, Math.min(MAX_RIDE_CLIP_SEC, Math.round((Date.now() - startWallMsRef.current) / 1000)));
      const fmt = chosenFormatRef.current ?? format;
      const blob = new Blob(chunksRef.current, { type: fmt.mimeType });
      chunksRef.current = [];
      setIsRecording(false);
      setRecordingSec(0);

      let savedClip: RideVideoClip | null = null;
      if (blob.size > 0) {
        const objectUrl = URL.createObjectURL(blob);
        savedClip = {
          id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          capturedAtIso: new Date().toISOString(),
          startElapsedSec: startElapsedSecRef.current,
          durationSec: durSec,
          label: 'Ride Clip',
          mimeType: fmt.mimeType,
          extension: fmt.extension,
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
          `${durSec}s .${fmt.extension} ready in Ride Summary`,
          'pb',
        );
      } else {
        optsRef.current.onNotify?.('Clip Empty', 'No video frames were recorded.', 'info');
      }

      const resolve = resolveStopRef.current;
      resolveStopRef.current = null;
      stopPromiseRef.current = null;
      resolve?.(savedClip);
    };

    recorder.start(250);
    live.onNotify?.('Recording Started', `Max ${MAX_RIDE_CLIP_SEC}s clip (Strava limit)`, 'info');

    clearTimer();
    timerRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startWallMsRef.current) / 1000);
      setRecordingSec(Math.min(MAX_RIDE_CLIP_SEC, elapsed));
      if (elapsed >= MAX_RIDE_CLIP_SEC) {
        void stopRecording();
      }
    }, 250);
  }, [stopRecording]);

  const toggleRecording = useCallback(() => {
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
      isRecordingRef.current = false;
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
