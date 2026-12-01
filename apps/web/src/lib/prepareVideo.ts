import { VIDEO_MAX_BYTES, VIDEO_MAX_EDGE, VIDEO_MAX_SEC } from '@circle/shared';
import { encodeFrame } from './shrinkPhoto';

/**
 * The phone-made copy of a picked video (`@circle/shared` → media, decision 23): H.264 + AAC in
 * an MP4 with fast start, longest edge ≤ VIDEO_MAX_EDGE, and a JPEG cover from its first frame.
 * Encoding runs on the phone with WebCodecs through mediabunny, loaded only when a video is picked
 * (its own chunk, not in the main bundle).
 *
 * Re-muxing writes a fresh file with no metadata tags (`tags: {}`): no location, no camera details.
 * The API checks again for location atoms.
 */

/** Why a video can't be used; `message` is for the student. */
export type VideoErrorReason = 'unsupported' | 'unreadable' | 'too_long' | 'too_big';

export const VIDEO_MESSAGES: Record<VideoErrorReason, string> = {
  unsupported: "This phone can't prepare videos yet. Try a photo.",
  unreadable: "Couldn't open that video. Try another one.",
  too_long: 'Videos can be up to 2 minutes.',
  too_big: 'This video is too big. Try a shorter one.',
};

/** A video we can't prepare. None of these get better by trying the same file again. */
export class VideoError extends Error {
  constructor(readonly reason: VideoErrorReason) {
    super(VIDEO_MESSAGES[reason]);
    this.name = 'VideoError';
  }
}

export interface PreparedVideo {
  /** `video/mp4`, ≤ VIDEO_MAX_BYTES. */
  blob: Blob;
  durationSec: number;
  width: number;
  height: number;
}

/** Highest video bitrate; long videos get less so the file stays under VIDEO_MAX_BYTES. */
export const VIDEO_BITRATE = 2_500_000;
export const AUDIO_BITRATE = 128_000;
/** Headroom for variable bitrate and the container. */
const SIZE_BUDGET = 0.85;
/** The size retry runs at this share of the first bitrate. */
const RETRY_FACTOR = 0.5;
/** Where the cover frame is taken (the very first frame is often black). */
const COVER_AT_SEC = 0.1;

const loadMediabunny = () => import('mediabunny');

/** Output size: longest edge ≤ VIDEO_MAX_EDGE, never upscaled, both even (H.264 needs that). */
export function targetSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, VIDEO_MAX_EDGE / Math.max(width, height));
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/** Video bitrate for a duration: VIDEO_BITRATE, or less when that would not fit VIDEO_MAX_BYTES. */
export function videoBitrate(durationSec: number): number {
  const budget = (SIZE_BUDGET * VIDEO_MAX_BYTES * 8) / Math.max(1, durationSec) - AUDIO_BITRATE;
  return Math.round(Math.min(VIDEO_BITRATE, budget));
}

const hasVideoEncoder = () => typeof globalThis.VideoEncoder === 'function';

/**
 * Makes the 720p copy of a picked video. `onProgress` gets 0–1 while encoding (it starts over if
 * the copy is too big and is made once more at a lower bitrate). Throws `VideoError`.
 */
export async function prepareVideo(file: Blob, onProgress?: (fraction: number) => void): Promise<PreparedVideo> {
  if (file.type && !file.type.startsWith('video/')) throw new VideoError('unreadable');
  if (!hasVideoEncoder()) throw new VideoError('unsupported');

  let mb: Awaited<ReturnType<typeof loadMediabunny>>;
  try {
    mb = await loadMediabunny();
  } catch {
    throw new VideoError('unsupported');
  }
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  try {
    let track: Awaited<ReturnType<typeof input.getPrimaryVideoTrack>>;
    let durationSec: number;
    try {
      track = await input.getPrimaryVideoTrack();
      durationSec = track ? await input.computeDuration() : 0;
    } catch {
      throw new VideoError('unreadable');
    }
    if (!track) throw new VideoError('unreadable');
    if (durationSec > VIDEO_MAX_SEC) throw new VideoError('too_long');

    const size = targetSize(track.displayWidth, track.displayHeight);
    const first = videoBitrate(durationSec);
    for (const bitrate of [first, Math.round(first * RETRY_FACTOR)]) {
      const target = new mb.BufferTarget();
      const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target });
      const conversion = await mb.Conversion.init({
        input,
        output,
        tracks: 'primary',
        video: {
          codec: 'avc',
          ...size,
          fit: 'fill',
          quality: new mb.Quality({ bitrate }),
          forceTranscode: true,
          // Bake the phone's rotation into the frames rather than keeping it as metadata.
          allowTransformationMetadata: false,
        },
        // AAC where the phone can encode it (or the audio already is AAC); otherwise the audio is dropped.
        audio: { codec: 'aac', quality: new mb.Quality({ bitrate: AUDIO_BITRATE }) },
        tags: {},
        showWarnings: false,
      });
      const videoKept = conversion.isValid && conversion.utilizedTracks.some((t) => t.type === 'video');
      if (!videoKept) {
        const why = conversion.discardedTracks.find((d) => d.track.type === 'video')?.reason;
        throw new VideoError(why === 'undecodable_source_codec' || why === 'unknown_source_codec' ? 'unreadable' : 'unsupported');
      }
      if (onProgress) conversion.onProgress = (p) => onProgress(Math.min(1, Math.max(0, p)));
      try {
        await conversion.execute();
      } catch {
        throw new VideoError('unsupported');
      }
      if (!target.buffer) throw new VideoError('unsupported');
      // A broken source can convert into a single frame with no length; the server would refuse it.
      if (mp4DurationSec(new Uint8Array(target.buffer)) < MIN_VIDEO_SEC) throw new VideoError('unreadable');
      const blob = new Blob([target.buffer], { type: 'video/mp4' });
      if (blob.size <= VIDEO_MAX_BYTES) return { blob, durationSec, ...size };
    }
    throw new VideoError('too_big');
  } finally {
    input.dispose();
  }
}

/** Shortest video we post (a real clip, not a single frame). */
export const MIN_VIDEO_SEC = 0.5;

/** Length from the MP4's `mvhd` (what the server reads), 0 when missing or unreadable. */
export function mp4DurationSec(buf: Uint8Array): number {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  for (let i = 4; i + 32 <= buf.length; i++) {
    // 'mvhd' = 6d 76 68 64; the box body follows the type.
    if (buf[i] !== 0x6d || buf[i + 1] !== 0x76 || buf[i + 2] !== 0x68 || buf[i + 3] !== 0x64) continue;
    const v1 = buf[i + 4] === 1;
    const timescale = view.getUint32(i + (v1 ? 24 : 16));
    const duration = v1 ? Number(view.getBigUint64(i + 28)) : view.getUint32(i + 20);
    return timescale > 0 ? duration / timescale : 0;
  }
  return 0;
}

/** The cover: the prepared video's frame at ~0.1 s as a JPEG (longest edge ≤ PHOTO_MAX_EDGE). Throws `VideoError`. */
export async function videoCover(video: Blob): Promise<Blob> {
  const mb = await loadMediabunny().catch(() => {
    throw new VideoError('unsupported');
  });
  const input = new mb.Input({ source: new mb.BlobSource(video), formats: mb.ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new VideoError('unreadable');
    const sink = new mb.CanvasSink(track);
    const start = await track.getFirstTimestamp();
    const frame = (await sink.getCanvas(start + COVER_AT_SEC)) ?? (await sink.getCanvas(start));
    if (!frame) throw new VideoError('unreadable');
    return await encodeFrame(frame.canvas, frame.canvas.width, frame.canvas.height);
  } catch (err) {
    throw err instanceof VideoError ? err : new VideoError('unreadable');
  } finally {
    input.dispose();
  }
}
