import { z } from 'zod';

/**
 * Shared photo uploads (the API's `media` module; docs/TECH.md → Community feed, decision 22).
 * 1. The web app shrinks the photo on the phone (canvas, JPEG, longest edge ≤ PHOTO_MAX_EDGE),
 *    which drops EXIF/GPS.
 * 2. `POST /api/media/uploads` → an `UploadTicket`: a one-time link to PUT the file straight to
 *    storage (S3 on AWS; the API itself locally). The file never passes through the API on AWS.
 * 3. `POST /api/media/:mediaId/complete` → `MediaReady`: the API checks it's a JPEG, strips every
 *    metadata segment again, stores the clean copy and returns where it's served (`/media/…`).
 * 4. The post or listing is created with the ready ids (`photoIds`); each id is used once, only by
 *    the person who uploaded it.
 * Videos come next (phone-made 720p copy, decision 23).
 */

/** Where an upload will be used. */
export const MEDIA_PURPOSES = ['post', 'listing'] as const;
export const mediaPurpose = z.enum(MEDIA_PURPOSES);
export type MediaPurpose = z.infer<typeof mediaPurpose>;

/** Longest edge after the phone shrinks a photo. */
export const PHOTO_MAX_EDGE = 1600;
/** Largest photo the API accepts after shrinking. */
export const PHOTO_MAX_BYTES = 2_000_000;
/** Photo uploads per account per day (docs/TECH.md → Limits). */
export const PHOTOS_PER_DAY = 15;

export const createUploadInput = z.object({
  kind: z.literal('photo'),
  contentType: z.literal('image/jpeg'),
  bytes: z.number().int().positive().max(PHOTO_MAX_BYTES),
  purpose: mediaPurpose,
});
export type CreateUploadInput = z.infer<typeof createUploadInput>;

/** One-time upload link. PUT the file to `uploadUrl` with exactly `headers`, before `expiresAt`. */
export const uploadTicket = z.object({
  mediaId: z.uuid(),
  uploadUrl: z.string().min(1),
  headers: z.record(z.string(), z.string()),
  expiresAt: z.iso.datetime(),
});
export type UploadTicket = z.infer<typeof uploadTicket>;

/** A cleaned photo, ready to attach. `url` is a same-origin path like `/media/<id>.jpg`. */
export const mediaReady = z.object({
  mediaId: z.uuid(),
  url: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
export type MediaReady = z.infer<typeof mediaReady>;
