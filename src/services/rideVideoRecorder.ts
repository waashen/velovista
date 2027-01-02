import type { RideVideoClip, VideoSourceConfig } from '../types/ride';

/**
 * Returns true when an active or starting clip recording must stop immediately
 * because the playback source switched to YouTube (ToS safeguard).
 */
export function shouldAutoStopRecordingForSource(
  sourceKind: VideoSourceConfig['kind'],
  isRecording: boolean,
  isStarting: boolean,
): boolean {
  return sourceKind === 'youtube' && (isRecording || isStarting);
}

export const MAX_RIDE_CLIP_SEC = 15;
export const MAX_RIDE_CLIPS = 2;

export const RIDE_CLIP_WIDTH = 1280;
export const RIDE_CLIP_HEIGHT = 720;
export const RIDE_CLIP_FPS = 30;
export const RIDE_CLIP_VIDEO_BITRATE = 3_500_000;
export const RIDE_CLIP_KEYFRAME_INTERVAL = 60; // 2s GOP at 30fps

export const RIDE_CLIP_AUDIO_SAMPLE_RATE = 48000;
export const RIDE_CLIP_AUDIO_CHANNELS = 2;
export const RIDE_CLIP_AUDIO_BITRATE = 64_000;

/** ISO/IEC 14496-3 AudioSpecificConfig: AAC-LC (objectType=2), 48 kHz (idx=3), stereo (ch=2). */
export const SILENT_AAC_LC_48KHZ_STEREO_ASC = new Uint8Array([0x11, 0x90]);

/** Verified raw ISO/IEC 14496-3 AAC-LC CPE payload: 1024 stereo samples of exact digital silence. */
export const SILENT_AAC_LC_48KHZ_STEREO_FRAME = new Uint8Array([
  0x21, 0x10, 0x04, 0x60, 0x8c, 0x1c,
]);

export function writeSilentAacTrack(
  muxer: {
    addAudioChunkRaw: (
      data: Uint8Array,
      type: 'key' | 'delta',
      timestamp: number,
      duration: number,
      meta?: EncodedAudioChunkMetadata,
    ) => void;
  },
  durationSec: number,
): number {
  const totalFrames = Math.max(
    1,
    Math.floor((Math.max(0, durationSec) * RIDE_CLIP_AUDIO_SAMPLE_RATE) / 1024),
  );
  for (let i = 0; i < totalFrames; i++) {
    const timestampUs = Math.round((i * 1024 * 1_000_000) / RIDE_CLIP_AUDIO_SAMPLE_RATE);
    const nextTimestampUs = Math.round(((i + 1) * 1024 * 1_000_000) / RIDE_CLIP_AUDIO_SAMPLE_RATE);
    muxer.addAudioChunkRaw(
      SILENT_AAC_LC_48KHZ_STEREO_FRAME,
      'key',
      timestampUs,
      nextTimestampUs - timestampUs,
      i === 0
        ? {
            decoderConfig: {
              codec: 'mp4a.40.2',
              sampleRate: RIDE_CLIP_AUDIO_SAMPLE_RATE,
              numberOfChannels: RIDE_CLIP_AUDIO_CHANNELS,
              description: SILENT_AAC_LC_48KHZ_STEREO_ASC,
            },
          }
        : undefined,
    );
  }
  return totalFrames;
}

export function createSilentAacInterleaver(muxer: {
  addAudioChunkRaw: (
    data: Uint8Array,
    type: 'key' | 'delta',
    timestamp: number,
    duration: number,
    meta?: EncodedAudioChunkMetadata,
  ) => void;
}): {
  advanceToUs: (targetEndUs: number) => void;
  writeOneFrame: () => void;
  getWrittenFrames: () => number;
} {
  let nextFrameIndex = 0;

  const emitNext = () => {
    const i = nextFrameIndex;
    const timestampUs = Math.round((i * 1024 * 1_000_000) / RIDE_CLIP_AUDIO_SAMPLE_RATE);
    const nextTimestampUs = Math.round(((i + 1) * 1024 * 1_000_000) / RIDE_CLIP_AUDIO_SAMPLE_RATE);
    muxer.addAudioChunkRaw(
      SILENT_AAC_LC_48KHZ_STEREO_FRAME,
      'key',
      timestampUs,
      nextTimestampUs - timestampUs,
      i === 0
        ? {
            decoderConfig: {
              codec: 'mp4a.40.2',
              sampleRate: RIDE_CLIP_AUDIO_SAMPLE_RATE,
              numberOfChannels: RIDE_CLIP_AUDIO_CHANNELS,
              description: SILENT_AAC_LC_48KHZ_STEREO_ASC,
            },
          }
        : undefined,
    );
    nextFrameIndex += 1;
  };

  return {
    advanceToUs(targetEndUs: number) {
      while (
        Math.round(((nextFrameIndex + 1) * 1024 * 1_000_000) / RIDE_CLIP_AUDIO_SAMPLE_RATE) <=
        targetEndUs
      ) {
        emitNext();
      }
    },
    writeOneFrame() {
      emitNext();
    },
    getWrittenFrames: () => nextFrameIndex,
  };
}

export function normalizeVideoChunkMetadata(
  meta?: EncodedVideoChunkMetadata,
): EncodedVideoChunkMetadata | undefined {
  if (!meta?.decoderConfig?.colorSpace) return meta;
  if (meta.decoderConfig.colorSpace.transfer !== 'iec61966-2-1') return meta;
  return {
    ...meta,
    decoderConfig: {
      ...meta.decoderConfig,
      colorSpace: {
        ...meta.decoderConfig.colorSpace,
        transfer: 'bt709',
      },
    },
  };
}

export const WEBCODECS_H264_CODECS = [
  'avc1.42001f', // H.264 Constrained Baseline, Level 3.1
  'avc1.42e01f', // H.264 Baseline, Level 3.1
  'avc1.4d001f', // H.264 Main Profile, Level 3.1
  'avc1.4d0028', // H.264 Main Profile, Level 4.0
  'avc1.640028', // H.264 High Profile, Level 4.0
] as const;

export interface Mp4BoxInspection {
  boxes: string[];
  hasFastStartMoov: boolean;
  isFragmented: boolean;
  hasAvc1: boolean;
  hasMp4a: boolean;
  mvhdDuration: number;
  isAvInterleaved: boolean;
  hasSrgbTransfer: boolean;
}

export interface WebCodecsMp4Result {
  blob: Blob;
  hasAudio: boolean;
  codec: string;
}

export interface WebCodecsMp4Session {
  readonly codec: string;
  readonly hasAudio: boolean;
  encodeCanvasFrame: (canvas: HTMLCanvasElement, frameIndex: number) => boolean;
  finalize: (encodedFrames: number) => Promise<WebCodecsMp4Result | null>;
  abort: () => void;
  getLastError: () => string | null;
  hasFatalError: () => boolean;
  getMuxedFrames: () => number;
}

export function computeCfrFrameTimestampUs(
  frameIndex: number,
  fps: number = RIDE_CLIP_FPS,
): number {
  return Math.round((frameIndex * 1_000_000) / fps);
}

export function computeCfrFrameDurationUs(fps: number = RIDE_CLIP_FPS): number {
  return Math.round(1_000_000 / fps);
}

export async function pickWebCodecsVideoConfig(options?: {
  width?: number;
  height?: number;
  fps?: number;
  bitrate?: number;
  isConfigSupported?: (config: VideoEncoderConfig) => Promise<{ supported?: boolean }>;
}): Promise<VideoEncoderConfig | null> {
  const check =
    options?.isConfigSupported ??
    (typeof VideoEncoder !== 'undefined' && typeof VideoEncoder.isConfigSupported === 'function'
      ? (config: VideoEncoderConfig) => VideoEncoder.isConfigSupported(config)
      : null);
  if (!check) return null;

  const width = options?.width ?? RIDE_CLIP_WIDTH;
  const height = options?.height ?? RIDE_CLIP_HEIGHT;
  const framerate = options?.fps ?? RIDE_CLIP_FPS;
  const bitrate = options?.bitrate ?? RIDE_CLIP_VIDEO_BITRATE;
  const hwModes: HardwareAcceleration[] = ['prefer-software', 'no-preference'];

  for (const hardwareAcceleration of hwModes) {
    for (const codec of WEBCODECS_H264_CODECS) {
      const candidate: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate,
        latencyMode: 'realtime',
        avc: { format: 'avc' },
        hardwareAcceleration,
      };
      try {
        const res = await check(candidate);
        if (res?.supported) {
          return candidate;
        }
      } catch {
        // ignore unsupported codec/option throw
      }
    }
  }
  return null;
}

export async function pickWebCodecsAudioConfig(options?: {
  sampleRate?: number;
  numberOfChannels?: number;
  bitrate?: number;
  isConfigSupported?: (config: AudioEncoderConfig) => Promise<{ supported?: boolean }>;
}): Promise<AudioEncoderConfig | null> {
  const check =
    options?.isConfigSupported ??
    (typeof AudioEncoder !== 'undefined' && typeof AudioEncoder.isConfigSupported === 'function'
      ? (config: AudioEncoderConfig) => AudioEncoder.isConfigSupported(config)
      : null);
  if (!check) return null;

  const candidate: AudioEncoderConfig = {
    codec: 'mp4a.40.2', // AAC-LC
    sampleRate: options?.sampleRate ?? RIDE_CLIP_AUDIO_SAMPLE_RATE,
    numberOfChannels: options?.numberOfChannels ?? RIDE_CLIP_AUDIO_CHANNELS,
    bitrate: options?.bitrate ?? RIDE_CLIP_AUDIO_BITRATE,
  };
  try {
    const res = await check(candidate);
    if (res?.supported) return candidate;
  } catch {
    // ignore unsupported codec throw
  }
  return null;
}

function readFourCc(view: DataView, offset: number): string {
  return (
    String.fromCharCode(view.getUint8(offset)) +
    String.fromCharCode(view.getUint8(offset + 1)) +
    String.fromCharCode(view.getUint8(offset + 2)) +
    String.fromCharCode(view.getUint8(offset + 3))
  );
}

function containsFourCc(bytes: Uint8Array, tag: string): boolean {
  const c0 = tag.charCodeAt(0);
  const c1 = tag.charCodeAt(1);
  const c2 = tag.charCodeAt(2);
  const c3 = tag.charCodeAt(3);
  for (let i = 0; i <= bytes.length - 4; i++) {
    if (
      bytes[i] === c0 &&
      bytes[i + 1] === c1 &&
      bytes[i + 2] === c2 &&
      bytes[i + 3] === c3
    ) {
      return true;
    }
  }
  return false;
}

function parseMvhdDuration(view: DataView, start: number, end: number): number {
  let offset = start;
  while (offset + 8 <= end) {
    const size32 = view.getUint32(offset);
    const type = readFourCc(view, offset + 4);
    let headerSize = 8;
    let boxSize = size32;
    if (size32 === 1) {
      if (offset + 16 > end) break;
      boxSize = Number(view.getBigUint64(offset + 8));
      headerSize = 16;
    } else if (size32 === 0) {
      boxSize = end - offset;
    }
    if (boxSize < headerSize || offset + boxSize > end) break;

    if (type === 'mvhd') {
      const payload = offset + headerSize;
      if (payload + 4 > end) return 0;
      const version = view.getUint8(payload);
      if (version === 0 && payload + 20 <= end) {
        return view.getUint32(payload + 16);
      }
      if (version === 1 && payload + 32 <= end) {
        return Number(view.getBigUint64(payload + 24));
      }
      return 0;
    }
    offset += boxSize;
  }
  return 0;
}

function hasSrgbColrTransfer(bytes: Uint8Array): boolean {
  for (let i = 0; i <= bytes.length - 16; i++) {
    if (
      bytes[i] === 0x63 && // 'c'
      bytes[i + 1] === 0x6f && // 'o'
      bytes[i + 2] === 0x6c && // 'l'
      bytes[i + 3] === 0x72 && // 'r'
      bytes[i + 4] === 0x6e && // 'n'
      bytes[i + 5] === 0x63 && // 'c'
      bytes[i + 6] === 0x6c && // 'l'
      bytes[i + 7] === 0x78 // 'x'
    ) {
      const transfer = (bytes[i + 10] << 8) | bytes[i + 11];
      if (transfer === 13) return true;
    }
  }
  return false;
}

function parseTrackChunkOffsets(view: DataView, start: number, end: number): number[][] {
  const tracks: number[][] = [];
  const walkContainer = (boxStart: number, boxEnd: number, target: number[] | null) => {
    let off = boxStart;
    while (off + 8 <= boxEnd) {
      const size32 = view.getUint32(off);
      const type = readFourCc(view, off + 4);
      let hdr = 8;
      let sz = size32;
      if (size32 === 1) {
        if (off + 16 > boxEnd) break;
        sz = Number(view.getBigUint64(off + 8));
        hdr = 16;
      } else if (size32 === 0) {
        sz = boxEnd - off;
      }
      if (sz < hdr || off + sz > boxEnd) break;
      const pay = off + hdr;
      if (type === 'trak') {
        const offsets: number[] = [];
        walkContainer(pay, off + sz, offsets);
        tracks.push(offsets);
      } else if (type === 'mdia' || type === 'minf' || type === 'stbl') {
        walkContainer(pay, off + sz, target);
      } else if (type === 'stco' && target && pay + 8 <= off + sz) {
        const count = view.getUint32(pay + 4);
        for (let i = 0; i < count && pay + 8 + i * 4 + 4 <= off + sz; i++) {
          target.push(view.getUint32(pay + 8 + i * 4));
        }
      }
      off += sz;
    }
  };
  walkContainer(start, end, null);
  return tracks;
}

export function inspectMp4TopLevelBoxes(buffer: ArrayBuffer): Mp4BoxInspection {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const total = buffer.byteLength;
  const boxes: string[] = [];
  let moovIndex = -1;
  let mdatIndex = -1;
  let hasAvc1 = false;
  let hasMp4a = false;
  let mvhdDuration = 0;
  let isAvInterleaved = true;
  let hasSrgbTransfer = false;

  let offset = 0;
  while (offset + 8 <= total) {
    const size32 = view.getUint32(offset);
    const type = readFourCc(view, offset + 4);
    let headerSize = 8;
    let boxSize = size32;
    if (size32 === 1) {
      if (offset + 16 > total) break;
      boxSize = Number(view.getBigUint64(offset + 8));
      headerSize = 16;
    } else if (size32 === 0) {
      boxSize = total - offset;
    }
    if (boxSize < headerSize || offset + boxSize > total) break;

    if (type === 'moov') {
      moovIndex = boxes.length;
      const moovStart = offset + headerSize;
      const moovEnd = offset + boxSize;
      const moovBytes = bytes.subarray(moovStart, moovEnd);
      hasAvc1 = containsFourCc(moovBytes, 'avc1');
      hasMp4a = containsFourCc(moovBytes, 'mp4a');
      mvhdDuration = parseMvhdDuration(view, moovStart, moovEnd);
      hasSrgbTransfer = hasSrgbColrTransfer(moovBytes);
      const trackOffsets = parseTrackChunkOffsets(view, moovStart, moovEnd);
      if (trackOffsets.length >= 2 && trackOffsets[0].length > 0 && trackOffsets[1].length > 0) {
        const videoOffsets = trackOffsets[0];
        const audioOffsets = trackOffsets[1];
        const audioFirst = audioOffsets[0];
        const videoLast = videoOffsets[videoOffsets.length - 1];
        isAvInterleaved = audioFirst < videoLast;
      }
    } else if (type === 'mdat' && mdatIndex === -1) {
      mdatIndex = boxes.length;
    }

    boxes.push(type);
    offset += boxSize;
  }

  return {
    boxes,
    hasFastStartMoov: moovIndex !== -1 && (mdatIndex === -1 || moovIndex < mdatIndex),
    isFragmented: boxes.includes('moof') || boxes.includes('mvex'),
    hasAvc1,
    hasMp4a,
    mvhdDuration,
    isAvInterleaved,
    hasSrgbTransfer,
  };
}

export async function createWebCodecsMp4Session(opts?: {
  width?: number;
  height?: number;
  fps?: number;
  videoBitrate?: number;
}): Promise<WebCodecsMp4Session | null> {
  if (
    typeof VideoEncoder === 'undefined' ||
    typeof VideoFrame === 'undefined'
  ) {
    return null;
  }

  const width = opts?.width ?? RIDE_CLIP_WIDTH;
  const height = opts?.height ?? RIDE_CLIP_HEIGHT;
  const fps = opts?.fps ?? RIDE_CLIP_FPS;
  const videoBitrate = opts?.videoBitrate ?? RIDE_CLIP_VIDEO_BITRATE;

  const videoConfig = await pickWebCodecsVideoConfig({
    width,
    height,
    fps,
    bitrate: videoBitrate,
  });
  if (!videoConfig) return null;

  const { Muxer, ArrayBufferTarget } = await import('mp4-muxer');

  let fatalError: unknown = null;
  let fatalErrorMessage: string | null = null;
  let closed = false;
  let muxedVideoChunks = 0;
  let lastChunkTimestampUs = -1;
  let muxer: InstanceType<typeof Muxer<InstanceType<typeof ArrayBufferTarget>>> | null = null;

  const recordError = (stage: string, err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[VeloTorq Video]', stage, err);
    if (!fatalError) {
      fatalError = err;
      fatalErrorMessage = `${stage}: ${msg}`;
    }
  };

  const target = new ArrayBufferTarget();
  muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
    },
    audio: {
      codec: 'aac',
      numberOfChannels: RIDE_CLIP_AUDIO_CHANNELS,
      sampleRate: RIDE_CLIP_AUDIO_SAMPLE_RATE,
    },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  const frameDurationUs = computeCfrFrameDurationUs(fps);
  const audioInterleaver = createSilentAacInterleaver(muxer);

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        // Guard against occasional non-monotonic timestamps from platform encoders
        if (chunk.timestamp <= lastChunkTimestampUs) {
          return;
        }
        lastChunkTimestampUs = chunk.timestamp;
        muxer?.addVideoChunk(chunk, normalizeVideoChunkMetadata(meta));
        muxedVideoChunks += 1;
        audioInterleaver.advanceToUs(chunk.timestamp + (chunk.duration ?? frameDurationUs));
      } catch (err) {
        recordError('muxVideo', err);
      }
    },
    error: (err) => {
      recordError('videoEncoder', err);
    },
  });

  try {
    videoEncoder.configure(videoConfig);
  } catch {
    try {
      videoEncoder.close();
    } catch {
      // ignore close errors
    }
    return null;
  }

  const safeCloseEncoders = () => {
    closed = true;
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // ignore
    }
  };

  return {
    codec: videoConfig.codec,
    hasAudio: true,
    encodeCanvasFrame(canvas: HTMLCanvasElement, frameIndex: number): boolean {
      if (
        closed ||
        fatalError ||
        videoEncoder.state !== 'configured' ||
        videoEncoder.encodeQueueSize > 12
      ) {
        return false;
      }
      let frame: VideoFrame | null = null;
      try {
        frame = new VideoFrame(canvas, {
          timestamp: computeCfrFrameTimestampUs(frameIndex, fps),
          duration: frameDurationUs,
        });
        videoEncoder.encode(frame, {
          keyFrame: frameIndex % RIDE_CLIP_KEYFRAME_INTERVAL === 0,
        });
        return true;
      } catch (err) {
        recordError('encodeCanvasFrame', err);
        return false;
      } finally {
        frame?.close();
      }
    },
    async finalize(encodedFrames: number): Promise<WebCodecsMp4Result | null> {
      if (closed) {
        return null;
      }
      closed = true;

      try {
        if (!fatalError && videoEncoder.state === 'configured') {
          await videoEncoder.flush();
        }
      } catch (err) {
        recordError('flush', err);
      } finally {
        try {
          if (videoEncoder.state !== 'closed') {
            videoEncoder.close();
          }
        } catch {
          // ignore close errors
        }
      }

      // Salvage valid already-muxed frames even if a late encoder/flush hiccup occurred
      if (!muxer || (muxedVideoChunks === 0 && encodedFrames <= 0) || muxedVideoChunks === 0) {
        if (muxedVideoChunks === 0 && !fatalErrorMessage) {
          fatalErrorMessage = 'no frames captured';
        }
        console.error(
          '[VeloTorq Video] finalize aborted',
          JSON.stringify({
            fatalError: fatalErrorMessage ?? (fatalError ? String(fatalError) : null),
            encodedFrames,
            muxedVideoChunks,
          }),
        );
        return null;
      }

      try {
        if (audioInterleaver.getWrittenFrames() === 0) {
          audioInterleaver.writeOneFrame();
        }
        muxer.finalize();
        return {
          blob: new Blob([target.buffer], { type: 'video/mp4' }),
          hasAudio: true,
          codec: videoConfig.codec,
        };
      } catch (err) {
        recordError('finalize', err);
        return null;
      }
    },
    abort: safeCloseEncoders,
    getLastError: () => fatalErrorMessage,
    hasFatalError: () => fatalError !== null,
    getMuxedFrames: () => muxedVideoChunks,
  };
}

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
  return `velotorq-${slugify(routeId)}-clip-${idx}-${slugify(clip.label)}.${clip.extension}`;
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
