import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VIDEO_MAX_BYTES, VIDEO_MAX_EDGE } from '@circle/shared';
import type * as Shrink from './shrinkPhoto';

/** What the code under test passed to `Conversion.init` (the fake's own classes inside). */
interface SeenConversion {
  video: { quality: { options: { bitrate: number } } } & Record<string, unknown>;
  audio: { codec: string };
  tags: unknown;
  output: { options: { format: { options: unknown } } };
}

/**
 * A stand-in for mediabunny (jsdom has no WebCodecs): records each conversion's options and
 * writes `fake.outputBytes` per attempt.
 */
/** A minimal MP4 buffer: just an `mvhd` (v0, timescale 1000) with `sec`, padded to `bytes`. */
const fakeMp4 = vi.hoisted(() => (bytes: number, sec: number): ArrayBuffer => {
  const buf = new ArrayBuffer(bytes);
  const view = new DataView(buf);
  new Uint8Array(buf).set([0x6d, 0x76, 0x68, 0x64], 4); // 'mvhd'
  // Box body starts at 8: version 8, creation 12, modification 16, timescale 20, duration 24.
  view.setUint32(20, 1000);
  view.setUint32(24, Math.round(sec * 1000));
  return buf;
});

const fake = vi.hoisted(() => ({
  track: { type: 'video', displayWidth: 1920, displayHeight: 1080, getFirstTimestamp: async () => 0 } as Record<string, unknown> | null,
  durationSec: 30,
  /** Bytes written by each attempt, in order. */
  outputBytes: [1000] as number[],
  /** Length written into each output's mvhd (0 = a broken one-frame copy). */
  outputSec: 30,
  valid: true,
  discarded: [] as Array<{ track: { type: string }; reason: string }>,
  conversions: [] as SeenConversion[],
  disposed: 0,
  frameAt: [] as number[],
}));

vi.mock('mediabunny', () => {
  class BufferTarget { buffer: ArrayBuffer | null = null; }
  return {
    ALL_FORMATS: [],
    BlobSource: class {},
    BufferTarget,
    Mp4OutputFormat: class { constructor(readonly options: unknown) {} },
    Output: class { constructor(readonly options: { target: BufferTarget }) {} },
    Quality: class { constructor(readonly options: unknown) {} },
    Input: class {
      getPrimaryVideoTrack = async () => fake.track;
      computeDuration = async () => fake.durationSec;
      dispose = () => { fake.disposed++; };
    },
    Conversion: {
      init: async (options: { output: { options: { target: BufferTarget } } }) => {
        fake.conversions.push(options as unknown as SeenConversion);
        const bytes = fake.outputBytes[fake.conversions.length - 1] ?? 1000;
        return {
          isValid: fake.valid,
          utilizedTracks: fake.valid && fake.track ? [fake.track] : [],
          discardedTracks: fake.discarded,
          onProgress: undefined as ((p: number) => void) | undefined,
          async execute() {
            this.onProgress?.(0.5);
            options.output.options.target.buffer = fakeMp4(Math.max(bytes, 40), fake.outputSec);
          },
        };
      },
    },
    CanvasSink: class {
      async getCanvas(t: number) {
        fake.frameAt.push(t);
        return t > 0.05 ? null : { canvas: { width: 1280, height: 720 } }; // only the very first frame decodes here
      }
    },
  };
});

vi.mock('./shrinkPhoto', async (importOriginal) => ({
  ...(await importOriginal<typeof Shrink>()),
  encodeFrame: async () => new Blob(['jpeg'], { type: 'image/jpeg' }),
}));

const { prepareVideo, targetSize, videoBitrate, videoCover, VideoError, VIDEO_BITRATE } = await import('./prepareVideo');

const mov = () => new Blob(['raw'], { type: 'video/quicktime' });

beforeEach(() => {
  vi.stubGlobal('VideoEncoder', class {});
  Object.assign(fake, {
    track: { type: 'video', displayWidth: 1920, displayHeight: 1080, getFirstTimestamp: async () => 0 },
    durationSec: 30, outputBytes: [1000], outputSec: 30, valid: true, discarded: [], conversions: [], disposed: 0, frameAt: [],
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('prepareVideo', () => {
  it('makes an H.264/AAC MP4 with fast start, no metadata tags, longest edge 1280', async () => {
    const progress: number[] = [];
    const out = await prepareVideo(mov(), (p) => progress.push(p));
    expect(out).toMatchObject({ durationSec: 30, width: 1280, height: 720 });
    expect(out.blob.type).toBe('video/mp4');
    expect(progress).toEqual([0.5]);
    const [c] = fake.conversions;
    expect(c!.video).toMatchObject({ codec: 'avc', width: 1280, height: 720, forceTranscode: true, allowTransformationMetadata: false });
    expect(c!.video.quality.options).toEqual({ bitrate: VIDEO_BITRATE });
    expect(c!.audio.codec).toBe('aac');
    expect(c!.tags).toEqual({}); // never copies the phone's tags (location)
    expect(c!.output.options.format.options).toEqual({ fastStart: 'in-memory' });
    expect(fake.disposed).toBe(1);
  });

  it('never upscales, and keeps both sides even', () => {
    expect(targetSize(640, 360)).toEqual({ width: 640, height: 360 });
    expect(targetSize(1080, 1920)).toEqual({ width: 720, height: VIDEO_MAX_EDGE });
    expect(targetSize(641, 359)).toEqual({ width: 642, height: 360 });
  });

  it('lowers the bitrate for long videos so they fit', () => {
    expect(videoBitrate(10)).toBe(VIDEO_BITRATE);
    expect(videoBitrate(120) * 120 / 8).toBeLessThan(VIDEO_MAX_BYTES * 0.85);
  });

  it('rejects videos over 2 minutes before converting', async () => {
    fake.durationSec = 121;
    await expect(prepareVideo(mov())).rejects.toMatchObject({ reason: 'too_long', message: 'Videos can be up to 2 minutes.' });
    expect(fake.conversions).toHaveLength(0);
    expect(fake.disposed).toBe(1);
  });

  it('tries once more at a lower bitrate when too big, then gives up', async () => {
    fake.outputBytes = [VIDEO_MAX_BYTES + 1, 1000];
    await expect(prepareVideo(mov())).resolves.toMatchObject({ width: 1280 });
    expect(fake.conversions.map((c) => c.video.quality.options.bitrate)).toEqual([VIDEO_BITRATE, VIDEO_BITRATE / 2]);

    fake.conversions = [];
    fake.outputBytes = [VIDEO_MAX_BYTES + 1, VIDEO_MAX_BYTES + 1];
    await expect(prepareVideo(mov())).rejects.toMatchObject({ reason: 'too_big', message: 'This video is too big. Try a shorter one.' });
    expect(fake.conversions).toHaveLength(2);
  });

  it("says the phone can't prepare videos without an encoder or when H.264 can't be made", async () => {
    vi.stubGlobal('VideoEncoder', undefined);
    const err = await prepareVideo(mov()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VideoError);
    expect(err).toMatchObject({ reason: 'unsupported', message: "This phone can't prepare videos yet. Try a photo." });

    vi.stubGlobal('VideoEncoder', class {});
    fake.valid = false;
    fake.discarded = [{ track: { type: 'video' }, reason: 'no_encodable_target_codec' }];
    await expect(prepareVideo(mov())).rejects.toMatchObject({ reason: 'unsupported' });

    fake.discarded = [{ track: { type: 'video' }, reason: 'undecodable_source_codec' }];
    await expect(prepareVideo(mov())).rejects.toMatchObject({ reason: 'unreadable' });
  });

  it('rejects files that are not videos or have no picture', async () => {
    await expect(prepareVideo(new Blob(['x'], { type: 'image/png' }))).rejects.toMatchObject({ reason: 'unreadable' });
    fake.track = null;
    await expect(prepareVideo(mov())).rejects.toMatchObject({ reason: 'unreadable' });
  });
});

describe('videoCover', () => {
  it('takes the frame at 0.1 s, or the first one, as a JPEG', async () => {
    const cover = await videoCover(new Blob(['mp4'], { type: 'video/mp4' }));
    expect(cover.type).toBe('image/jpeg');
    expect(fake.frameAt).toEqual([0.1, 0]);
    expect(fake.disposed).toBe(1);
  });
  it('refuses a broken source that converts into a single frame with no length', async () => {
    fake.outputSec = 0;
    await expect(prepareVideo(new File(['x'], 'clip.webm', { type: 'video/webm' }))).rejects.toMatchObject({ reason: 'unreadable' });
  });
});
