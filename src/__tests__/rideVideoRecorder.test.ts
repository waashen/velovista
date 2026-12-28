import { describe, expect, it } from 'vitest';
import type { RideVideoClip } from '../types/ride';
import {
  MAX_RIDE_CLIP_SEC,
  buildClipFilename,
  pickSupportedVideoMimeType,
} from '../services/rideVideoRecorder';

describe('rideVideoRecorder helpers', () => {
  it('caps recorded clip duration at Strava 30s limit', () => {
    expect(MAX_RIDE_CLIP_SEC).toBe(30);
  });

  it('prefers MP4/H.264, falls back to VP9/VP8 WebM, and returns null when unsupported', () => {
    expect(
      pickSupportedVideoMimeType((m) => m === 'video/mp4;codecs=avc1.42E01E' || m === 'video/webm'),
    ).toEqual({ mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' });

    expect(pickSupportedVideoMimeType((m) => m === 'video/webm;codecs=vp9')).toEqual({
      mimeType: 'video/webm;codecs=vp9',
      extension: 'webm',
    });

    expect(pickSupportedVideoMimeType((m) => m === 'video/webm;codecs=vp8')).toEqual({
      mimeType: 'video/webm;codecs=vp8',
      extension: 'webm',
    });

    expect(pickSupportedVideoMimeType(() => false)).toBeNull();
  });

  it('builds sanitized clip download filenames', () => {
    const clip: RideVideoClip = {
      id: 'clip-1',
      capturedAtIso: '2026-12-27T21:00:00.000Z',
      startElapsedSec: 18,
      durationSec: 12,
      label: 'Ride Clip!',
      mimeType: 'video/mp4',
      extension: 'mp4',
      sizeBytes: 1_250_000,
      objectUrl: 'blob:http://localhost:5173/abc',
    };
    expect(buildClipFilename("Alpine Pass '26", clip, 0)).toBe(
      'velovista-alpine-pass-26-clip-01-ride-clip.mp4',
    );
  });
});
