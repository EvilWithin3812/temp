import { randomUUID } from 'node:crypto';
import {
  PHOTO_MAX_BYTES,
  PHOTO_MAX_EDGE,
  type CreateUploadInput,
  type MediaReady,
  type UploadTicket,
} from '@circle/shared';
import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import type { Viewer } from '../auth';
import { jpegDimensions, stripJpegMetadata } from './jpeg';
import { finalKey, publicUrl, rawKey } from './keys';
import { transitionMedia, UNFINISHED_UPLOAD_TTL_MS } from './mediaState';
import type { ObjectStore } from './objectStore';
import type { MediaRepository } from './repository';
import type { MediaAttacher, MediaRecord } from './types';

/** Upload links last 10 minutes. */
export const UPLOAD_LINK_TTL_SEC = 10 * 60;
/** One hour: short enough that a deleted post's photo stops being served soon after (CloudFront and browsers honour it). */
export const MEDIA_CACHE_CONTROL = 'public, max-age=3600';
const JPEG = 'image/jpeg';

/**
 * Photo uploads (docs/TECH.md → Community feed, decision 22; the flow is in packages/shared
 * `media.ts`). Owned by the media module, with the upload state machine (`mediaState.ts`).
 * - `createUpload`: a `requested` row and a one-time upload link (straight to S3 on AWS). Also
 *   sweeps unfinished uploads older than a day.
 * - `complete`: checks the uploaded JPEG, strips every metadata segment, stores the clean copy at
 *   `media/<id>.jpg`, deletes the raw upload: `requested → ready`.
 * - As the feed's and market's `MediaAttacher`: `ready → attached` with the new post or listing,
 *   URLs for display, and deleting a post's photos.
 * Rate limits are per account, in the routes.
 */
export interface MediaService extends MediaAttacher {
  createUpload(viewer: Viewer, input: CreateUploadInput): Promise<UploadTicket>;
  /**
   * Uploader only (404 otherwise). 409 if nothing was uploaded yet; 400 if it isn't a JPEG, is
   * over PHOTO_MAX_BYTES or bigger than PHOTO_MAX_EDGE (the upload is then deleted: ask again).
   * Idempotent once ready.
   */
  complete(viewer: Viewer, mediaId: string): Promise<MediaReady>;
}

export interface MediaServiceDeps {
  repo: MediaRepository;
  objects: ObjectStore;
  now: Clock;
}

function toReady(r: MediaRecord): MediaReady {
  if (r.width === null || r.height === null) throw new Error('Media is not ready');
  return { mediaId: r.id, url: publicUrl(r.id), width: r.width, height: r.height };
}

export function createMediaService({ repo, objects, now }: MediaServiceDeps): MediaService {
  const notFound = () => new AppError('not_found', 'Upload not found');

  /** Unfinished uploads: rows first, then their raw files (best effort; S3 also expires `uploads/` after 2 days). */
  async function sweepUnfinished(at: Date): Promise<void> {
    const ids = await repo.deleteRequestedBefore(new Date(at.getTime() - UNFINISHED_UPLOAD_TTL_MS));
    await Promise.allSettled(ids.map((id) => objects.delete(rawKey(id))));
  }

  /** The row once another request finished it, else 409. */
  async function alreadyDone(mediaId: string): Promise<MediaReady> {
    const row = await repo.findById(mediaId);
    if (row && row.status !== 'requested') return toReady(row);
    throw new AppError('conflict', 'Upload the photo first.');
  }

  /** Checks and cleans the raw upload; throws `invalid` for anything we won't store. */
  function clean(raw: Buffer): { jpeg: Buffer; width: number; height: number } {
    if (raw.length > PHOTO_MAX_BYTES) throw new AppError('invalid', 'The photo is too large.');
    const jpeg = stripJpegMetadata(raw);
    const { width, height } = jpegDimensions(jpeg);
    if (Math.max(width, height) > PHOTO_MAX_EDGE) {
      throw new AppError('invalid', `The photo is too big: at most ${PHOTO_MAX_EDGE} px on its longest side.`);
    }
    return { jpeg, width, height };
  }

  return {
    async createUpload(viewer, input) {
      const at = now();
      await sweepUnfinished(at);
      const row = await repo.insert({
        id: randomUUID(),
        authorId: viewer.authorId,
        purpose: input.purpose,
        bytes: input.bytes,
        createdAt: at,
      });
      const { url, headers } = await objects.presignUpload(rawKey(row.id), {
        contentType: JPEG,
        bytes: row.bytes,
        expiresInSec: UPLOAD_LINK_TTL_SEC,
      });
      return {
        mediaId: row.id,
        uploadUrl: url,
        headers,
        expiresAt: new Date(at.getTime() + UPLOAD_LINK_TTL_SEC * 1000).toISOString(),
      };
    },

    async complete(viewer, mediaId) {
      const row = await repo.findById(mediaId);
      if (!row || row.authorId !== viewer.authorId) throw notFound();
      if (row.status !== 'requested') return toReady(row);
      const raw = await objects.get(rawKey(mediaId));
      if (!raw) return alreadyDone(mediaId);

      let cleaned: ReturnType<typeof clean>;
      try {
        cleaned = clean(raw);
      } catch (err) {
        // Nothing we won't serve stays in storage; the row is swept with the other unfinished ones.
        await objects.delete(rawKey(mediaId));
        throw err;
      }
      transitionMedia(row.status, 'ready');
      await objects.put(finalKey(mediaId), cleaned.jpeg, { contentType: JPEG, cacheControl: MEDIA_CACHE_CONTROL });
      const ready = await repo.markReady(mediaId, { width: cleaned.width, height: cleaned.height }, now());
      await objects.delete(rawKey(mediaId));
      return ready ? toReady(ready) : alreadyDone(mediaId);
    },

    async attach(authorId, owner, mediaIds) {
      if (mediaIds.length === 0) return;
      const invalid = (why: string) => new AppError('invalid', `photoIds: ${why}`);
      if (new Set(mediaIds).size !== mediaIds.length) throw invalid('each photo can be used once');
      const rows = new Map((await repo.findByIds(mediaIds)).map((r) => [r.id, r]));
      for (const id of mediaIds) {
        const r = rows.get(id);
        if (!r || r.authorId !== authorId) throw invalid('unknown photo');
        if (r.purpose !== owner.purpose) throw invalid(`this photo was uploaded for a ${r.purpose}`);
        if (r.status === 'requested') throw invalid('this photo has not finished uploading');
        if (r.status === 'attached') throw invalid('this photo is already used');
        transitionMedia(r.status, 'attached');
      }
      // Re-checked under row locks: a concurrent use of the same photo loses here.
      if (!(await repo.attach(authorId, owner, mediaIds, now()))) throw invalid('this photo is already used');
    },

    async urlsFor(purpose, ownerIds) {
      const ids = await repo.idsFor(purpose, ownerIds);
      return new Map([...ids].map(([ownerId, mediaIds]) => [ownerId, mediaIds.map(publicUrl)]));
    },

    async deleteFor(owner) {
      const ids = (await repo.idsFor(owner.purpose, [owner.id])).get(owner.id) ?? [];
      if (ids.length === 0) return;
      // Files first: if this fails, the rows are still there to retry from.
      await Promise.all(ids.flatMap((id) => [objects.delete(finalKey(id)), objects.delete(rawKey(id))]));
      await repo.deleteMany(ids);
    },
  };
}
