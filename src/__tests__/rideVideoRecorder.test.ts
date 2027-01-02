import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { RideVideoClip } from '../types/ride';
import {
  RIDE_CLIP_AUDIO_CHANNELS,
  RIDE_CLIP_AUDIO_SAMPLE_RATE,
  RIDE_CLIP_FPS,
  buildClipFilename,
  computeCfrFrameDurationUs,
  computeCfrFrameTimestampUs,
  createSilentAacInterleaver,
  createWebCodecsMp4Session,
  inspectMp4TopLevelBoxes,
  normalizeVideoChunkMetadata,
  pickSupportedVideoMimeType,
  pickWebCodecsAudioConfig,
  pickWebCodecsVideoConfig,
  shouldAutoStopRecordingForSource,
} from '../services/rideVideoRecorder';

describe('rideVideoRecorder helpers', () => {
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
      'velotorq-alpine-pass-26-clip-01-ride-clip.mp4',
    );
  });

  it('computes constant frame rate (CFR) microsecond timestamps and duration', () => {
    expect(computeCfrFrameDurationUs(30)).toBe(33333);
    expect(computeCfrFrameTimestampUs(0, 30)).toBe(0);
    expect(computeCfrFrameTimestampUs(1, 30)).toBe(33333);
    expect(computeCfrFrameTimestampUs(30, 30)).toBe(1_000_000);
    expect(computeCfrFrameTimestampUs(90, RIDE_CLIP_FPS)).toBe(3_000_000);
  });

  it('selects H.264 WebCodecs config prioritizing Constrained Baseline software encoding with fallback', async () => {
    const swBaseline = await pickWebCodecsVideoConfig({
      isConfigSupported: async (cfg) => ({
        supported: cfg.codec === 'avc1.42001f' && cfg.hardwareAcceleration === 'prefer-software',
      }),
    });
    expect(swBaseline).toMatchObject({
      codec: 'avc1.42001f',
      avc: { format: 'avc' },
      latencyMode: 'realtime',
      hardwareAcceleration: 'prefer-software',
      framerate: 30,
      width: 1280,
      height: 720,
    });

    const defaultFallback = await pickWebCodecsVideoConfig({
      isConfigSupported: async (cfg) => ({
        supported: cfg.codec === 'avc1.4d0028' && cfg.hardwareAcceleration === 'no-preference',
      }),
    });
    expect(defaultFallback).toMatchObject({
      codec: 'avc1.4d0028',
      avc: { format: 'avc' },
      latencyMode: 'realtime',
      hardwareAcceleration: 'no-preference',
    });

    const none = await pickWebCodecsVideoConfig({
      isConfigSupported: async () => ({ supported: false }),
    });
    expect(none).toBeNull();
  });

  it('normalizes sRGB transfer characteristic to bt709 and preserves video transfers', () => {
    const srgbMeta: EncodedVideoChunkMetadata = {
      decoderConfig: {
        codec: 'avc1.4d001f',
        colorSpace: { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'bt709', fullRange: false },
      },
    };
    expect(normalizeVideoChunkMetadata(srgbMeta)?.decoderConfig?.colorSpace?.transfer).toBe('bt709');
    expect(srgbMeta.decoderConfig?.colorSpace?.transfer).toBe('iec61966-2-1');

    const videoMeta: EncodedVideoChunkMetadata = {
      decoderConfig: {
        codec: 'avc1.42001f',
        colorSpace: { primaries: 'smpte170m', transfer: 'smpte170m', matrix: 'smpte170m', fullRange: false },
      },
    };
    expect(normalizeVideoChunkMetadata(videoMeta)).toBe(videoMeta);
  });

  it('selects AAC-LC 48kHz stereo audio config or returns null when unsupported', async () => {
    const cfg = await pickWebCodecsAudioConfig({
      isConfigSupported: async (c) => ({
        supported: c.codec === 'mp4a.40.2' && c.sampleRate === 48000 && c.numberOfChannels === 2,
      }),
    });
    expect(cfg).toMatchObject({
      codec: 'mp4a.40.2',
      sampleRate: RIDE_CLIP_AUDIO_SAMPLE_RATE,
      numberOfChannels: RIDE_CLIP_AUDIO_CHANNELS,
    });

    const none = await pickWebCodecsAudioConfig({
      isConfigSupported: async () => ({ supported: false }),
    });
    expect(none).toBeNull();
  });

  it('muxes progressive fast-start MP4 with moov before mdat, no moof, avc1 + mp4a', () => {
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: { codec: 'avc', width: 1280, height: 720 },
      audio: { codec: 'aac', numberOfChannels: 2, sampleRate: 48000 },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    // Minimal valid AVCDecoderConfigurationRecord (avcC) for Main Profile Level 4.0
    const avcC = new Uint8Array([
      0x01, 0x4d, 0x00, 0x28, 0xff, 0xe1, 0x00, 0x04, 0x67, 0x4d, 0x00, 0x28, 0x01, 0x00, 0x04,
      0x68, 0xee, 0x3c, 0x80,
    ]);
    const fakeVideoFrame = new Uint8Array([0x00, 0x00, 0x00, 0x04, 0x65, 0x88, 0x84, 0x00]);

    const frameDurUs = computeCfrFrameDurationUs(30);
    const interleaver = createSilentAacInterleaver(muxer);
    for (let i = 0; i < 60; i++) {
      const ts = computeCfrFrameTimestampUs(i, 30);
      muxer.addVideoChunkRaw(
        fakeVideoFrame,
        i === 0 ? 'key' : 'delta',
        ts,
        frameDurUs,
        i === 0
          ? normalizeVideoChunkMetadata({
              decoderConfig: {
                codec: 'avc1.42001f',
                description: avcC,
                colorSpace: {
                  primaries: 'bt709',
                  transfer: 'iec61966-2-1',
                  matrix: 'bt709',
                  fullRange: false,
                },
              },
            })
          : undefined,
      );
      interleaver.advanceToUs(ts + frameDurUs);
    }
    expect(interleaver.getWrittenFrames()).toBeGreaterThanOrEqual(90);

    muxer.finalize();

    const inspection = inspectMp4TopLevelBoxes(target.buffer);
    expect(inspection.boxes[0]).toBe('ftyp');
    expect(inspection.hasFastStartMoov).toBe(true);
    expect(inspection.isFragmented).toBe(false);
    expect(inspection.hasAvc1).toBe(true);
    expect(inspection.hasMp4a).toBe(true);
    expect(inspection.mvhdDuration).toBeGreaterThan(0);
    expect(inspection.isAvInterleaved).toBe(true);
    expect(inspection.hasSrgbTransfer).toBe(false);
  });

  it('skips non-monotonic chunks and salvages muxed MP4 frames after a late flush error', async () => {
    const origVE = (globalThis as { VideoEncoder?: unknown }).VideoEncoder;
    const origVF = (globalThis as { VideoFrame?: unknown }).VideoFrame;
    const origEVC = (globalThis as { EncodedVideoChunk?: unknown }).EncodedVideoChunk;
    const avcC = new Uint8Array([
      0x01, 0x42, 0x00, 0x1f, 0xff, 0xe1, 0x00, 0x04, 0x67, 0x42, 0x00, 0x1f, 0x01, 0x00, 0x04,
      0x68, 0xce, 0x38, 0x80,
    ]);
    const rawKey = new Uint8Array([0x00, 0x00, 0x00, 0x04, 0x65, 0x88, 0x84, 0x00]);
    const rawDelta = new Uint8Array([0x00, 0x00, 0x00, 0x04, 0x41, 0x9a, 0x24, 0x00]);

    class MockEncodedVideoChunk {
      type: 'key' | 'delta';
      timestamp: number;
      duration: number;
      byteLength: number;
      private data: Uint8Array;
      constructor(init: { type: 'key' | 'delta'; timestamp: number; duration: number; data: Uint8Array }) {
        this.type = init.type;
        this.timestamp = init.timestamp;
        this.duration = init.duration;
        this.data = init.data;
        this.byteLength = init.data.byteLength;
      }
      copyTo(dest: Uint8Array) {
        dest.set(this.data);
      }
    }

    class MockVideoFrame {
      close() {}
    }

    class MockVideoEncoder {
      static async isConfigSupported() {
        return { supported: true };
      }
      state: 'configured' | 'closed' = 'configured';
      encodeQueueSize = 0;
      private out: (chunk: unknown, meta?: unknown) => void;
      private idx = 0;
      constructor(init: { output: (chunk: unknown, meta?: unknown) => void }) {
        this.out = init.output;
      }
      configure() {}
      encode() {
        const makeChunk = (ts: number, isKey: boolean) =>
          new MockEncodedVideoChunk({
            type: isKey ? 'key' : 'delta',
            timestamp: ts,
            duration: 33333,
            data: isKey ? rawKey : rawDelta,
          });
        if (this.idx === 0) {
          this.out(makeChunk(0, true), {
            decoderConfig: { codec: 'avc1.42001f', description: avcC },
          });
          // Duplicate non-monotonic timestamp must be skipped cleanly instead of throwing
          this.out(makeChunk(0, false));
        } else {
          this.out(makeChunk(this.idx * 33333, false));
        }
        this.idx += 1;
      }
      async flush() {
        throw new Error('simulated late flush error');
      }
      close() {
        this.state = 'closed';
      }
    }

    (globalThis as { VideoEncoder?: unknown }).VideoEncoder = MockVideoEncoder;
    (globalThis as { VideoFrame?: unknown }).VideoFrame = MockVideoFrame;
    (globalThis as { EncodedVideoChunk?: unknown }).EncodedVideoChunk = MockEncodedVideoChunk;
    try {
      const session = await createWebCodecsMp4Session();
      expect(session).not.toBeNull();
      const fakeCanvas = { width: 1280, height: 720 } as HTMLCanvasElement;
      expect(session!.encodeCanvasFrame(fakeCanvas, 0)).toBe(true);
      expect(session!.encodeCanvasFrame(fakeCanvas, 1)).toBe(true);
      expect(session!.getMuxedFrames()).toBe(2);
      expect(session!.hasFatalError()).toBe(false);

      const res = await session!.finalize(2);
      expect(res).not.toBeNull();
      expect(res!.blob.size).toBeGreaterThan(0);
      expect(res!.codec).toBe('avc1.42001f');
      const inspection = inspectMp4TopLevelBoxes(await res!.blob.arrayBuffer());
      expect(inspection.hasFastStartMoov).toBe(true);
      expect(inspection.hasAvc1).toBe(true);
    } finally {
      (globalThis as { VideoEncoder?: unknown }).VideoEncoder = origVE;
      (globalThis as { VideoFrame?: unknown }).VideoFrame = origVF;
      (globalThis as { EncodedVideoChunk?: unknown }).EncodedVideoChunk = origEVC;
    }
  });

  it('auto-stops active or starting recordings when source switches to youtube', () => {
    expect(shouldAutoStopRecordingForSource('youtube', true, false)).toBe(true);
    expect(shouldAutoStopRecordingForSource('youtube', false, true)).toBe(true);
    expect(shouldAutoStopRecordingForSource('youtube', true, true)).toBe(true);
    expect(shouldAutoStopRecordingForSource('youtube', false, false)).toBe(false);
    expect(shouldAutoStopRecordingForSource('procedural', true, false)).toBe(false);
    expect(shouldAutoStopRecordingForSource('local', true, false)).toBe(false);
  });

  it('guards useRideVideoRecorder against YouTube mid-recording frames and async startup races', () => {
    const hookSrc = fs.readFileSync(path.resolve('src/hooks/useRideVideoRecorder.ts'), 'utf8');
    expect(hookSrc).toMatch(/shouldAutoStopRecordingForSource/);
    expect(hookSrc).toMatch(/optsRef\.current\.sourceKind === 'youtube'/);
    expect(hookSrc).toMatch(/abortRequestedRef\.current\s*\|\|\s*optsRef\.current\.sourceKind === 'youtube'/);
  });

  it('positions youtube-mode top bar strictly above youtube-stage with zero overlap and hides capture buttons', () => {
    const cockpitCss = fs.readFileSync(path.resolve('src/styles/cockpit.css'), 'utf8');
    const stageCss = fs.readFileSync(path.resolve('src/styles/stage.css'), 'utf8');
    const topBarSrc = fs.readFileSync(
      path.resolve('src/components/Cockpit/TopHeaderBar.tsx'),
      'utf8',
    );

    const ytTopBarMatch = cockpitCss.match(
      /\.app-shell\.youtube-mode\s+\.top-bar\s*\{([^}]+)\}/,
    );
    const ytStageMatch = stageCss.match(
      /\.app-shell\.youtube-mode\s+\.youtube-stage\s*\{([^}]+)\}/,
    );
    expect(ytTopBarMatch, 'missing .app-shell.youtube-mode .top-bar rule').not.toBeNull();
    expect(ytStageMatch, 'missing .app-shell.youtube-mode .youtube-stage rule').not.toBeNull();

    const barTop = Number(ytTopBarMatch![1].match(/top:\s*(\d+)px/)?.[1]);
    const barHeight = Number(ytTopBarMatch![1].match(/height:\s*(\d+)px/)?.[1]);
    const stageTop = Number(ytStageMatch![1].match(/top:\s*(\d+)px/)?.[1]);
    expect(barTop + barHeight).toBeLessThanOrEqual(stageTop);

    expect(stageCss).toMatch(/\.app-shell\.youtube-mode\s+\.pause-ribbon\s*\{[^}]*top:\s*\d+px/);
    expect(topBarSrc).toMatch(/videoSource\.kind !== 'youtube'\s*&&\s*rideStarted\s*&&\s*onCaptureScreenshot/);
    expect(topBarSrc).toMatch(/videoSource\.kind !== 'youtube'\s*&&\s*rideStarted\s*&&\s*onToggleRecordClip/);
  });
});
