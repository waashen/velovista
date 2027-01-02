import type { VideoSourceConfig } from '../types/ride';

export interface StageControlAvailability {
  isVideoPlayback: boolean;
  canUTurn: boolean;
  canExploreRoute3D: boolean;
  canCycleCamera3D: boolean;
}

/**
 * Resolves which 3D-road cockpit controls are valid for the active stage source.
 * Linear YouTube and local MP4 playback cannot visually U-turn, fly through 3D terrain, or switch 3D camera angles.
 */
export function getStageControlAvailability(
  sourceKind: VideoSourceConfig['kind'],
): StageControlAvailability {
  const isProcedural3D = sourceKind === 'procedural';
  return {
    isVideoPlayback: !isProcedural3D,
    canUTurn: isProcedural3D,
    canExploreRoute3D: isProcedural3D,
    canCycleCamera3D: isProcedural3D,
  };
}

/**
 * Extracts YouTube 11-character video ID from standard watch, short, mobile, live, or embed URLs.
 */
export function extractYouTubeVideoId(urlOrId: string): string | null {
  const trimmed = urlOrId.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  const patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})(?![a-zA-Z0-9_-])/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})(?![a-zA-Z0-9_-])/,
    /youtube(?:-nocookie)?\.com\/embed\/([a-zA-Z0-9_-]{11})(?![a-zA-Z0-9_-])/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})(?![a-zA-Z0-9_-])/,
    /youtube\.com\/live\/([a-zA-Z0-9_-]{11})(?![a-zA-Z0-9_-])/,
  ];
  for (const re of patterns) {
    const m = re.exec(trimmed);
    if (m) return m[1];
  }
  return null;
}

/**
 * Maps YouTube IFrame Player `onError` codes to clear, actionable recovery copy.
 */
export function describeYouTubePlayerError(errorCode?: number): string {
  switch (errorCode) {
    case 101:
    case 150:
      return 'This video’s creator disabled embedded playback outside YouTube. Pick one of the verified 4K presets or paste another embed-enabled YouTube URL.';
    case 100:
      return 'This YouTube video is unavailable (removed or set to private). Pick one of the verified 4K presets or paste another YouTube URL.';
    case 2:
      return 'Invalid YouTube video ID. Paste a full youtube.com/watch?v=… or youtu.be/… link.';
    case 153:
      return 'YouTube blocked embedded playback because browser referrer headers were stripped. Check browser shields/privacy settings or switch to the 3D Scenic Road.';
    case 5:
    default:
      return 'YouTube stream could not be played in this embedded player. Pick another 4K preset or switch to the 3D Scenic Road.';
  }
}
