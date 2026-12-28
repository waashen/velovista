import { useCallback, useEffect, useRef, useState } from 'react';
import type { RideScreenshot, UnitSystem } from '../types/ride';
import {
  composeRideScreenshotDataUrl,
  evaluateAutoScreenshotTrigger,
} from '../services/rideScreenshots';

export type StageCaptureProvider = () => HTMLCanvasElement | HTMLVideoElement | null;

interface UseRideScreenshotsOptions {
  rideStarted: boolean;
  isPaused: boolean;
  routeName: string;
  elapsedSec: number;
  distanceM: number;
  powerW: number;
  speedKmh: number;
  cadenceRpm: number;
  ftpWatts: number;
  gradePct: number;
  segmentsCompleted: number;
  boostActive: boolean;
  unitSystem: UnitSystem;
  onNotify?: (title: string, subtitle: string, type?: 'info' | 'pb' | 'segment') => void;
}

export function useRideScreenshots(opts: UseRideScreenshotsOptions) {
  const [screenshots, setScreenshots] = useState<RideScreenshot[]>([]);
  const captureProviderRef = useRef<StageCaptureProvider | null>(null);
  const lastCaptureElapsedRef = useRef<number>(-999);
  const prevSegmentsRef = useRef<number>(0);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const screenshotsRef = useRef<RideScreenshot[]>(screenshots);
  screenshotsRef.current = screenshots;

  const registerCaptureProvider = useCallback((fn: StageCaptureProvider | null) => {
    captureProviderRef.current = fn;
  }, []);

  const clearScreenshots = useCallback(() => {
    setScreenshots([]);
    screenshotsRef.current = [];
    lastCaptureElapsedRef.current = -999;
    prevSegmentsRef.current = 0;
  }, []);

  const captureSnapshot = useCallback(
    (label: string, notify = false): RideScreenshot | null => {
      const provider = captureProviderRef.current;
      if (!provider) {
        if (notify) {
          optsRef.current.onNotify?.(
            'Screenshot Unavailable',
            'Switch to 3D Scenic Road or local video to capture snapshots.',
            'info',
          );
        }
        return null;
      }
      const source = provider();
      if (!source) {
        if (notify) {
          optsRef.current.onNotify?.(
            'Screenshot Unavailable',
            'Stage frame is not ready yet.',
            'info',
          );
        }
        return null;
      }
      const live = optsRef.current;
      const dataUrl = composeRideScreenshotDataUrl(source, {
        routeName: live.routeName,
        elapsedSec: live.elapsedSec,
        distanceM: live.distanceM,
        powerW: live.powerW,
        speedKmh: live.speedKmh,
        cadenceRpm: live.cadenceRpm,
        unitSystem: live.unitSystem,
        label,
      });
      if (!dataUrl) {
        if (notify) {
          optsRef.current.onNotify?.(
            'Screenshot Failed',
            'Could not read the current video or 3D frame.',
            'info',
          );
        }
        return null;
      }
      const shot: RideScreenshot = {
        id: `shot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        capturedAtIso: new Date().toISOString(),
        elapsedSec: live.elapsedSec,
        label,
        dataUrl,
        powerW: live.powerW,
        speedKmh: live.speedKmh,
        distanceM: live.distanceM,
      };
      lastCaptureElapsedRef.current = live.elapsedSec;
      const next = [...screenshotsRef.current, shot];
      screenshotsRef.current = next;
      setScreenshots(next);
      if (notify) {
        live.onNotify?.('Screenshot Captured', `${label} saved for Ride Summary`, 'pb');
      }
      return shot;
    },
    [],
  );

  // Automatic highlight capture during active riding
  useEffect(() => {
    if (!opts.rideStarted || opts.isPaused) {
      prevSegmentsRef.current = opts.segmentsCompleted;
      return;
    }

    const triggerLabel = evaluateAutoScreenshotTrigger({
      elapsedSec: opts.elapsedSec,
      powerW: opts.powerW,
      ftpWatts: opts.ftpWatts,
      gradePct: opts.gradePct,
      segmentsCompleted: opts.segmentsCompleted,
      prevSegmentsCompleted: prevSegmentsRef.current,
      boostActive: opts.boostActive,
      existingCount: screenshotsRef.current.length,
      lastCaptureElapsedSec: lastCaptureElapsedRef.current,
    });
    prevSegmentsRef.current = opts.segmentsCompleted;

    if (triggerLabel) {
      captureSnapshot(triggerLabel, false);
    }
  }, [
    opts.rideStarted,
    opts.isPaused,
    opts.elapsedSec,
    opts.powerW,
    opts.ftpWatts,
    opts.gradePct,
    opts.segmentsCompleted,
    opts.boostActive,
    captureSnapshot,
  ]);

  return {
    screenshots,
    registerCaptureProvider,
    captureSnapshot,
    clearScreenshots,
  };
}
