import type { RideVideoClip } from '../types/ride';

export const MAX_RIDE_CLIP_SEC = 30;
export const MAX_RIDE_CLIPS = 2;

const CANDIDATE_MIME_TYPES: Array<{ mimeType: string; extension: 'mp4' | 'webm' }> = [
  { mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' },
  { mimeType: 'video/mp4', extension: 'mp4' },
  { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
  { mimeType: 'video/webm;codecs=vp8', extension: 'webm' },
  { mimeType: 'video/webm', extension: 'webm' },
];

export function pickSupportedVideoMimeType(
  isTypeSupported?: (mime: string) => boolean,
): { mimeType: string; extension: 'mp4' | 'webm' } | null {
  const check =
    isTypeSupported ??
    (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? (mime: string) => MediaRecorder.isTypeSupported(mime)
      : null);
  if (!check) return null;
  for (const candidate of CANDIDATE_MIME_TYPES) {
    try {
      if (check(candidate.mimeType)) return candidate;
    } catch {
      // ignore browser throw on unknown codec string
    }
  }
  return null;
}

function slugify(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'clip'
  );
}

export function buildClipFilename(
  routeId: string,
  clip: RideVideoClip,
  index: number,
): string {
  const idx = String(index + 1).padStart(2, '0');
  return `velovista-${slugify(routeId)}-clip-${idx}-${slugify(clip.label)}.${clip.extension}`;
}

export function downloadRideVideoClip(
  routeId: string,
  clip: RideVideoClip,
  index: number,
): void {
  if (typeof document === 'undefined') return;
  const a = document.createElement('a');
  a.href = clip.objectUrl;
  a.download = buildClipFilename(routeId, clip, index);
  a.click();
}
