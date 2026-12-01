/**
 * Photo upload lifecycle (web), one per picked photo. This file owns it (docs/TECH.md → State
 * machines → Photo upload (web)):
 *
 *   shrinking → uploading → ready
 *   shrinking → failed            (the phone couldn't open it: only Remove)
 *   uploading → failed → uploading (Retry; the shrunk copy is kept)
 *   any → removed                 (gone from the list; late results for it are ignored)
 *
 * Pure data and a reducer; `usePhotoUploads` runs the work (shrink, upload) and dispatches events.
 */

export type PhotoUpload =
  | { status: 'shrinking'; key: string }
  | { status: 'uploading'; key: string; blob: Blob; preview?: string; progress: number }
  | { status: 'ready'; key: string; preview?: string; mediaId: string }
  | { status: 'failed'; key: string; blob?: Blob; preview?: string; message: string };

export type PhotoEvent =
  | { type: 'added'; key: string }
  | { type: 'shrunk'; key: string; blob: Blob; preview?: string }
  | { type: 'progress'; key: string; fraction: number }
  | { type: 'uploaded'; key: string; mediaId: string }
  | { type: 'failed'; key: string; message: string }
  | { type: 'retried'; key: string }
  | { type: 'removed'; key: string }
  | { type: 'cleared' };

/** Applies one event. Events that don't fit the photo's current state change nothing. */
export function photoUploadsReducer(items: PhotoUpload[], event: PhotoEvent): PhotoUpload[] {
  switch (event.type) {
    case 'added':
      return [...items, { status: 'shrinking', key: event.key }];
    case 'removed':
      return items.filter((p) => p.key !== event.key);
    case 'cleared':
      return [];
    default:
      return items.map((p) => (p.key === event.key ? transition(p, event) : p));
  }
}

function transition(p: PhotoUpload, e: PhotoEvent): PhotoUpload {
  switch (e.type) {
    case 'shrunk':
      return p.status === 'shrinking' ? { status: 'uploading', key: p.key, blob: e.blob, preview: e.preview, progress: 0 } : p;
    case 'progress':
      return p.status === 'uploading' ? { ...p, progress: Math.min(1, Math.max(0, e.fraction)) } : p;
    case 'uploaded':
      return p.status === 'uploading' ? { status: 'ready', key: p.key, preview: p.preview, mediaId: e.mediaId } : p;
    case 'failed':
      if (p.status === 'shrinking') return { status: 'failed', key: p.key, message: e.message };
      if (p.status === 'uploading') return { status: 'failed', key: p.key, blob: p.blob, preview: p.preview, message: e.message };
      return p;
    case 'retried':
      return canRetry(p) ? { status: 'uploading', key: p.key, blob: p.blob, preview: p.preview, progress: 0 } : p;
    default:
      return p;
  }
}

/** Only an upload can be retried; a photo the phone couldn't open has nothing to send. */
export const canRetry = (p: PhotoUpload): p is Extract<PhotoUpload, { status: 'failed' }> & { blob: Blob } =>
  p.status === 'failed' && p.blob !== undefined;

/** Whether the photos can go with the post or listing: every one ready, ids in order. */
export type PhotoGate = { ok: true; ids: string[] } | { ok: false; missing: string };

export function photoGate(items: PhotoUpload[]): PhotoGate {
  if (items.some((p) => p.status === 'failed')) return { ok: false, missing: 'Retry or remove photo' };
  if (items.some((p) => p.status !== 'ready')) return { ok: false, missing: 'Uploading…' };
  return { ok: true, ids: items.map((p) => (p.status === 'ready' ? p.mediaId : '')) };
}
