import { describe, expect, it } from 'vitest';
import type { RideScreenshot } from '../types/ride';
import {
  MAX_RIDE_SCREENSHOTS,
  buildScreenshotFilename,
  evaluateAutoScreenshotTrigger,
} from '../services/rideScreenshots';

const baseParams = {
  elapsedSec: 60,
  powerW: 180,
  ftpWatts: 220,
  gradePct: 1,
  segmentsCompleted: 0,
  prevSegmentsCompleted: 0,
  boostActive: false,
  existingCount: 1,
  lastCaptureElapsedSec: 12,
};

describe('rideScreenshots helpers', () => {
  it('captures Early Ride once elapsedSec reaches 12s', () => {
    expect(
      evaluateAutoScreenshotTrigger({
        ...baseParams,
        elapsedSec: 8,
        existingCount: 0,
        lastCaptureElapsedSec: -999,
      }),
    ).toBeNull();
    expect(
      evaluateAutoScreenshotTrigger({
        ...baseParams,
        elapsedSec: 12,
        existingCount: 0,
        lastCaptureElapsedSec: -999,
      }),
    ).toBe('Early Ride');
  });

  it('enforces cooldown and 4-screenshot cap', () => {
    expect(
      evaluateAutoScreenshotTrigger({
        ...baseParams,
        elapsedSec: 30,
        lastCaptureElapsedSec: 12,
        powerW: 320,
      }),
    ).toBeNull();
    expect(
      evaluateAutoScreenshotTrigger({
        ...baseParams,
        elapsedSec: 400,
        powerW: 350,
        existingCount: MAX_RIDE_SCREENSHOTS,
      }),
    ).toBeNull();
  });

  it('triggers Sprint Peak, Segment Highlight, Climb Effort, and periodic Ride Highlight', () => {
    expect(
      evaluateAutoScreenshotTrigger({
        ...baseParams,
        segmentsCompleted: 1,
        prevSegmentsCompleted: 0,
      }),
    ).toBe('Segment Highlight');

    expect(
      evaluateAutoScreenshotTrigger({
        ...baseParams,
        powerW: 260,
        ftpWatts: 220,
      }),
    ).toBe('Sprint Peak');

    expect(
      evaluateAutoScreenshotTrigger({
        ...baseParams,
        gradePct: 6.2,
      }),
    ).toBe('Climb Effort');

    expect(
      evaluateAutoScreenshotTrigger({
        ...baseParams,
        elapsedSec: 200,
        lastCaptureElapsedSec: 12,
      }),
    ).toBe('Ride Highlight');
  });

  it('sanitizes screenshot download filenames cleanly', () => {
    const shot: RideScreenshot = {
      id: 'shot-1',
      capturedAtIso: '2026-12-27T20:00:00.000Z',
      elapsedSec: 42,
      label: 'Sprint Peak!',
      dataUrl: 'data:image/jpeg;base64,abc',
      powerW: 340,
      speedKmh: 44,
      distanceM: 520,
    };
    expect(buildScreenshotFilename('Alpe d’Huez', shot, 0)).toBe(
      'velovista-alpe-d-huez-01-sprint-peak.jpg',
    );
  });
});
