import { clamp } from '../utils/math';

/**
 * Maps rider speed vs reference speed to video playbackRate with pause hysteresis.
 */
export function computeTargetPlaybackRate(
  riderSpeedKmh: number,
  refSpeedKmh: number,
  wasPaused: boolean = false,
  unlinkFromPower: boolean = false,
): number {
  if (unlinkFromPower) {
    return 1;
  }
  const pauseThreshold = wasPaused ? 2.0 : 1.5;
  if (riderSpeedKmh < pauseThreshold) {
    return 0;
  }
  const safeRef = Math.max(8, refSpeedKmh);
  return Math.round(clamp(riderSpeedKmh / safeRef, 0.2, 2.5) * 100) / 100;
}

/**
 * Quantizes playback rate to standard YouTube IFrame API supported values.
 */
export function quantizeYouTubeRate(rate: number): number {
  const rates = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  let best = 1;
  let minDiff = Infinity;
  for (const r of rates) {
    const d = Math.abs(r - rate);
    if (d < minDiff) {
      minDiff = d;
      best = r;
    }
  }
  return best;
}

/**
 * Extracts YouTube 11-character video ID from standard watch, short, or embed URLs.
 */
export function extractYouTubeVideoId(urlOrId: string): string | null {
  const trimmed = urlOrId.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  const patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const m = re.exec(trimmed);
    if (m) return m[1];
  }
  return null;
}
