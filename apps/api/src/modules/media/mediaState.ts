import { AppError } from '../../http/errors';

/**
 * Media upload lifecycle (docs/TECH.md → State machines → Media upload). Owned by the media
 * module; only its service changes a media row's status, and only through `transitionMedia()`.
 *
 *   requested → ready → attached
 *
 * - requested: an upload link was issued; the file may not be there yet.
 * - ready: the API checked the file and stored the copy it serves (photos: JPEG, metadata
 *   stripped; videos: MP4 with no location atoms, duration read from the file).
 * - attached: used by exactly one post or listing; final. A video is attached together with its
 *   cover photo, to one post.
 * Photos and videos share this lifecycle (`kind` on the row).
 * An upload never attached (`requested` or `ready`) older than `UNFINISHED_UPLOAD_TTL_MS` is swept
 * (row and its raw or served object).
 * Deleting a post deletes its media (rows and objects), whatever their status.
 */
export type MediaStatus = 'requested' | 'ready' | 'attached';

export const MEDIA_TRANSITIONS: Readonly<Record<MediaStatus, readonly MediaStatus[]>> = {
  requested: ['ready'],
  ready: ['attached'],
  attached: [],
};

/** Uploads never attached (still `requested` or `ready`) are swept after a day. */
export const UNFINISHED_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;

export function canTransitionMedia(from: MediaStatus, to: MediaStatus): boolean {
  return MEDIA_TRANSITIONS[from].includes(to);
}

/** Returns `to`, or throws `conflict` for an illegal transition. */
export function transitionMedia(from: MediaStatus, to: MediaStatus): MediaStatus {
  if (!canTransitionMedia(from, to)) throw new AppError('conflict', `This upload is already ${from}`);
  return to;
}

/** Whether a `requested` upload created at `createdAt` is due for the sweep at `now`. */
export function isUnfinishedUploadStale(createdAt: Date, now: Date): boolean {
  return now.getTime() - createdAt.getTime() > UNFINISHED_UPLOAD_TTL_MS;
}
