/**
 * Video upload lifecycle (web), for the one video a post can carry. This file owns it
 * (docs/TECH.md → State machines → Video upload (web)):
 *
 *   preparing → uploading → ready
 *   preparing → failed             (too long, too big, or the phone can't encode: only Remove)
 *   uploading → failed → uploading (Retry; the prepared copy, the cover and whichever of the two
 *                                   already uploaded are kept)
 *   any → none                     (removed or replaced; late results for it are ignored)
 *
 * `uploading` sends the cover (a photo upload) and the video; it is `ready` once both are.
 * Every event carries the `key` of the pick it belongs to, so results for a removed or replaced
 * video change nothing. Pure data and a reducer; `useVideoUpload` runs the work.
 */

/** The prepared copy and its cover, kept for a retry. */
export interface PreparedFiles {
  video: Blob;
  cover: Blob;
  /** Object URL of the cover for the tile (none in jsdom). */
  coverUrl?: string;
  durationSec: number;
}

/** What has already uploaded (a retry sends only the rest). */
export interface UploadedIds {
  mediaId?: string;
  posterId?: string;
}

export type VideoUpload =
  | { status: 'preparing'; key: string; progress: number }
  | { status: 'uploading'; key: string; files: PreparedFiles; done: UploadedIds; progress: number }
  | { status: 'ready'; key: string; coverUrl?: string; durationSec: number; mediaId: string; posterId: string }
  | { status: 'failed'; key: string; message: string; files?: PreparedFiles; done: UploadedIds };

export type VideoEvent =
  | { type: 'picked'; key: string }
  | { type: 'prepareProgress'; key: string; fraction: number }
  | { type: 'prepared'; key: string; files: PreparedFiles }
  | { type: 'uploadProgress'; key: string; fraction: number }
  | { type: 'coverUploaded'; key: string; posterId: string }
  | { type: 'videoUploaded'; key: string; mediaId: string }
  | { type: 'failed'; key: string; message: string }
  | { type: 'retried'; key: string }
  | { type: 'removed' };

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Applies one event to the attached video (`null`: none). Events that don't fit change nothing. */
export function videoUploadReducer(state: VideoUpload | null, event: VideoEvent): VideoUpload | null {
  if (event.type === 'picked') return { status: 'preparing', key: event.key, progress: 0 };
  if (event.type === 'removed') return null;
  if (!state || state.key !== event.key) return state;
  switch (event.type) {
    case 'prepareProgress':
      return state.status === 'preparing' ? { ...state, progress: clamp(event.fraction) } : state;
    case 'prepared':
      return state.status === 'preparing'
        ? { status: 'uploading', key: state.key, files: event.files, done: {}, progress: 0 }
        : state;
    case 'uploadProgress':
      return state.status === 'uploading' ? { ...state, progress: clamp(event.fraction) } : state;
    case 'coverUploaded':
      return state.status === 'uploading' ? settle({ ...state, done: { ...state.done, posterId: event.posterId } }) : state;
    case 'videoUploaded':
      return state.status === 'uploading' ? settle({ ...state, done: { ...state.done, mediaId: event.mediaId } }) : state;
    case 'failed':
      if (state.status === 'preparing') return { status: 'failed', key: state.key, message: event.message, done: {} };
      if (state.status === 'uploading') return { status: 'failed', key: state.key, message: event.message, files: state.files, done: state.done };
      return state;
    case 'retried':
      return canRetryVideo(state) ? { status: 'uploading', key: state.key, files: state.files, done: state.done, progress: 0 } : state;
  }
}

/** `uploading` becomes `ready` once both the cover and the video are up. */
function settle(s: Extract<VideoUpload, { status: 'uploading' }>): VideoUpload {
  const { mediaId, posterId } = s.done;
  return mediaId && posterId
    ? { status: 'ready', key: s.key, coverUrl: s.files.coverUrl, durationSec: s.files.durationSec, mediaId, posterId }
    : s;
}

/** Only an upload can be retried; a video that couldn't be prepared has nothing to send. */
export const canRetryVideo = (v: VideoUpload | null): v is Extract<VideoUpload, { status: 'failed' }> & { files: PreparedFiles } =>
  v?.status === 'failed' && v.files !== undefined;

/** The cover's object URL, wherever the state holds one. */
export const coverUrlOf = (v: VideoUpload | null): string | undefined =>
  !v || v.status === 'preparing' ? undefined : v.status === 'ready' ? v.coverUrl : v.files?.coverUrl;

/** Whether the video can go with the post, or what's still in the way (the Post button's label). */
export type VideoGate = { ok: true; video: { mediaId: string; posterId: string } } | { ok: false; missing: string };

export function videoGate(v: VideoUpload | null): VideoGate {
  if (!v) return { ok: false, missing: 'Add a video' };
  switch (v.status) {
    case 'preparing':
      return { ok: false, missing: 'Preparing video…' };
    case 'uploading':
      return { ok: false, missing: 'Uploading…' };
    case 'failed':
      return { ok: false, missing: canRetryVideo(v) ? 'Retry or remove video' : "Can't use this video" };
    case 'ready':
      return { ok: true, video: { mediaId: v.mediaId, posterId: v.posterId } };
  }
}
