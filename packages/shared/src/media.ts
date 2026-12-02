import { z } from 'zod';

/**
 * Shared photo uploads (the API's `media` module; docs/TECH.md → Community feed, decision 22).
 * 1. The web app shrinks the photo on the phone (canvas, JPEG, longest edge ≤ PHOTO_MAX_EDGE),
 *    which drops EXIF/GPS.
 * 2. `POST /api/media/uploads` → an `UploadTicket`: a one-time link to PUT the file straight to
 *    storage (S3 on AWS; the API itself locally). The file never passes through the API on AWS.
 * 3. `POST /api/media/:mediaId/complete` → `MediaReady`: the API checks it's a JPEG, strips every
 *    metadata segment again, stores the clean copy and returns where it's served (`/media/…`).
 * 4. The post, listing or Lost & Found item is created with the ready ids (`photoIds`); each id is
 *    used once, only by the person who uploaded it.
 * Videos (decision 23): the phone makes a 720p H.264 MP4 copy (WebCodecs; re-muxing also drops
 * metadata) and a JPEG cover from the first frame. The cover is a normal photo upload; the video
 * is a `kind: 'video'` upload. The API checks it's an MP4 with no location atoms, reads its real
 * duration and stores `media/<id>.mp4`. A post attaches both with `CreatePostInput.video`.
 * Phones that can't encode get a friendly message for now (the Lambda fallback comes later).
 */

/** Where an upload will be used: a feed post, a Buy & Sell listing or a Lost & Found item. */
export const MEDIA_PURPOSES = ['post', 'listing', 'lost'] as const;
export const mediaPurpose = z.enum(MEDIA_PURPOSES);
export type MediaPurpose = z.infer<typeof mediaPurpose>;

/** Longest edge after the phone shrinks a photo. */
export const PHOTO_MAX_EDGE = 1600;
/** Largest photo the API accepts after shrinking. */
export const PHOTO_MAX_BYTES = 2_000_000;
/** Photo uploads per account per day (docs/TECH.md → Limits). */
export const PHOTOS_PER_DAY = 15;
/** Longest edge of the phone-made video copy (720p). */
export const VIDEO_MAX_EDGE = 1280;
/** Longest video a post can carry. */
export const VIDEO_MAX_SEC = 120;
/** Largest video the API accepts (a 2-minute 720p copy is about 25 MB). */
export const VIDEO_MAX_BYTES = 40_000_000;
/** Video uploads per account per day (docs/TECH.md → Limits). */
export const VIDEOS_PER_DAY = 3;

export const createUploadInput = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('photo'),
    contentType: z.literal('image/jpeg'),
    bytes: z.number().int().positive().max(PHOTO_MAX_BYTES),
    purpose: mediaPurpose,
  }),
  /** Feed posts only. */
  z.object({
    kind: z.literal('video'),
    contentType: z.literal('video/mp4'),
    bytes: z.number().int().positive().max(VIDEO_MAX_BYTES),
    purpose: z.literal('post'),
  }),
]);
export type CreateUploadInput = z.infer<typeof createUploadInput>;

/** One-time upload link. PUT the file to `uploadUrl` with exactly `headers`, before `expiresAt`. */
export const uploadTicket = z.object({
  mediaId: z.uuid(),
  uploadUrl: z.string().min(1),
  headers: z.record(z.string(), z.string()),
  expiresAt: z.iso.datetime(),
});
export type UploadTicket = z.infer<typeof uploadTicket>;

/**
 * A checked upload, ready to attach. `url` is a same-origin path like `/media/<id>.jpg` or
 * `/media/<id>.mp4`. `durationSec` is set for videos only (read from the file by the API).
 */
export const mediaReady = z.object({
  mediaId: z.uuid(),
  kind: z.enum(['photo', 'video']),
  url: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  durationSec: z.number().positive().optional(),
});
export type MediaReady = z.infer<typeof mediaReady>;
