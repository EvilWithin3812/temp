import { randomUUID } from 'node:crypto';
import {
  PHOTO_MAX_BYTES,
  PHOTO_MAX_EDGE,
  VIDEO_MAX_BYTES,
  VIDEO_MAX_EDGE,
  VIDEO_MAX_SEC,
  type CreateUploadInput,
  type MediaReady,
  type UploadTicket,
} from '@circle/shared';
import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import type { Viewer } from '../auth';
import { jpegDimensions, stripJpegMetadata } from './jpeg';
import { CONTENT_TYPES, finalKey, publicUrl, rawKey } from './keys';
import { transitionMedia, UNFINISHED_UPLOAD_TTL_MS } from './mediaState';
import { inspectMp4 } from './mp4';
import type { ObjectStore } from './objectStore';
import type { MediaRepository } from './repository';
import type { AttachedMedia, LinkedMedia, MediaAttacher, MediaFacts, MediaKind, MediaOwner, MediaRecord } from './types';

/** Upload links last 10 minutes. */
export const UPLOAD_LINK_TTL_SEC = 10 * 60;
/** One hour: short enough that a deleted post's photo or video stops being served soon after (CloudFront and browsers honour it). */
export const MEDIA_CACHE_CONTROL = 'public, max-age=3600';
/**
 * Encoders round: a 1280 px copy can come out a few pixels wider after alignment, and a clip cut
 * at exactly 120 s can end a frame or an audio packet later. Allowed on top of the limits.
 */
export const VIDEO_EDGE_SLACK_PX = 8;
export const VIDEO_DURATION_SLACK_SEC = 0.5;

/**
 * Photo and video uploads (docs/TECH.md → Community feed, decisions 22 and 23; the flow is in
 * packages/shared `media.ts`). Owned by the media module, with the upload state machine
 * (`mediaState.ts`); photos and videos share it.
 * - `createUpload`: a `requested` row and a one-time upload link (straight to S3 on AWS). Also
 *   sweeps unfinished uploads older than a day.
 * - `complete`: photos: checks the JPEG, strips every metadata segment and stores the clean copy
 *   at `media/<id>.jpg`. Videos: checks the MP4 has no location atoms, reads its duration and size
 *   (`mp4.ts`) and copies it to `media/<id>.mp4` as is. Then deletes the raw upload: `requested → ready`.
 * - As the feed's, market's and lostfound's `MediaAttacher`: `ready → attached` with the new post,
 *   listing or Lost & Found item
 *   (photos, or a video and its cover at positions 0 and 1), what to show, and deleting it all.
 * Rate limits are per account and kind, in the routes.
 */
export interface MediaService extends MediaAttacher {
  createUpload(viewer: Viewer, input: CreateUploadInput): Promise<UploadTicket>;
  /**
   * Uploader only (404 otherwise). 409 if nothing was uploaded yet; 400 if the file isn't what it
   * should be (photo: a JPEG ≤ PHOTO_MAX_BYTES and PHOTO_MAX_EDGE; video: an MP4 ≤ VIDEO_MAX_BYTES,
   * VIDEO_MAX_SEC and VIDEO_MAX_EDGE, with no location), and the upload is then deleted: ask again.
   * Idempotent once ready.
   */
  complete(viewer: Viewer, mediaId: string): Promise<MediaReady>;
  /**
   * One-off moves of photos stored elsewhere (`npm run lost:move-photos`): checks and cleans
   * `jpeg` exactly like `complete` (400 `invalid` otherwise, nothing stored), stores it, and
   * attaches it to `owner` as the next photo, as if `authorId` had uploaded it at `at`.
   */
  importPhoto(authorId: string, owner: MediaOwner, jpeg: Buffer, at: Date): Promise<void>;
}

export interface MediaServiceDeps {
  repo: MediaRepository;
  objects: ObjectStore;
  now: Clock;
}

function toReady(r: MediaRecord): MediaReady {
  if (r.width === null || r.height === null) throw new Error('Media is not ready');
  return {
    mediaId: r.id,
    kind: r.kind,
    url: publicUrl(r.id, r.kind),
    width: r.width,
    height: r.height,
    ...(r.durationSec !== null ? { durationSec: r.durationSec } : {}),
  };
}

/** A post's or listing's linked rows as what it shows: a video (position 0) and its cover, or photos. */
function toAttached(linked: readonly LinkedMedia[]): AttachedMedia | null {
  const video = linked.find((m) => m.kind === 'video');
  if (video) {
    const poster = linked.find((m) => m.kind === 'photo');
    if (!poster || video.durationSec === null) return null; // never written that way (attachVideo)
    return {
      kind: 'video',
      url: publicUrl(video.id, 'video'),
      posterUrl: publicUrl(poster.id, 'photo'),
      durationSec: video.durationSec,
    };
  }
  return linked.length ? { kind: 'photos', urls: linked.map((m) => publicUrl(m.id, 'photo')) } : null;
}

/** A file the API will store: a cleaned body to put, or (videos) the raw upload to copy as is. */
type Checked = { facts: MediaFacts; cleaned: Buffer | null };

/** Checks and cleans a raw photo; throws `invalid` for anything we won't store. */
function checkPhoto(raw: Buffer): Checked {
  if (raw.length > PHOTO_MAX_BYTES) throw new AppError('invalid', 'The photo is too large.');
  const jpeg = stripJpegMetadata(raw);
  const { width, height } = jpegDimensions(jpeg);
  if (Math.max(width, height) > PHOTO_MAX_EDGE) {
    throw new AppError('invalid', `The photo is too big: at most ${PHOTO_MAX_EDGE} px on its longest side.`);
  }
  return { facts: { width, height, durationSec: null }, cleaned: jpeg };
}

/** Checks a raw video (MP4, no location, length and size); throws `invalid` otherwise. */
function checkVideo(raw: Buffer): Checked {
  if (raw.length > VIDEO_MAX_BYTES) throw new AppError('invalid', 'The video is too large.');
  const { width, height, durationSec } = inspectMp4(raw);
  if (durationSec > VIDEO_MAX_SEC + VIDEO_DURATION_SLACK_SEC) {
    throw new AppError('invalid', `The video is too long: at most ${VIDEO_MAX_SEC / 60} minutes.`);
  }
  if (Math.max(width, height) > VIDEO_MAX_EDGE + VIDEO_EDGE_SLACK_PX) {
    throw new AppError('invalid', `The video is too big: at most ${VIDEO_MAX_EDGE} px on its longest side.`);
  }
  return { facts: { width, height, durationSec }, cleaned: null };
}

const CHECKS: Record<MediaKind, (raw: Buffer) => Checked> = { photo: checkPhoto, video: checkVideo };

/** How an attach field names its uploads in errors ("photoIds: this photo …", "video: the cover …"). */
interface Wanted {
  id: string;
  kind: MediaKind;
  /** "photo", "video", "cover" */
  noun: string;
  /** "this photo", "the video", "the cover" */
  label: string;
}

export function createMediaService({ repo, objects, now }: MediaServiceDeps): MediaService {
  const notFound = () => new AppError('not_found', 'Upload not found');

  /**
   * Uploads never posted (unfinished, or ready but never attached): rows first, then their files
   * (best effort; S3 also expires `uploads/` after 2 days). Ready-but-unused copies would otherwise
   * stay stored and reachable forever.
   */
  async function sweepUnfinished(at: Date): Promise<void> {
    const stale = await repo.deleteUnattachedBefore(new Date(at.getTime() - UNFINISHED_UPLOAD_TTL_MS));
    await Promise.allSettled(
      stale.map(({ id, kind, status }) => objects.delete(status === 'ready' ? finalKey(id, kind) : rawKey(id, kind))),
    );
  }

  /** The row once another request finished it, else 409. */
  async function alreadyDone(mediaId: string, kind: MediaKind): Promise<MediaReady> {
    const row = await repo.findById(mediaId);
    if (row && row.status !== 'requested') return toReady(row);
    throw new AppError('conflict', `Upload the ${kind} first.`);
  }

  /**
   * Checks every wanted upload is usable by `authorId` for `owner` (400 `invalid` with `field`
   * otherwise), then attaches them in order under row locks.
   */
  async function attachChecked(authorId: string, owner: MediaOwner, field: string, wanted: readonly Wanted[]) {
    const invalid = (why: string) => new AppError('invalid', `${field}: ${why}`);
    const rows = new Map((await repo.findByIds(wanted.map((w) => w.id))).map((r) => [r.id, r]));
    for (const w of wanted) {
      const r = rows.get(w.id);
      if (!r || r.authorId !== authorId) throw invalid(`unknown ${w.noun}`);
      if (r.kind !== w.kind) throw invalid(`${w.label} is a ${r.kind} upload`);
      if (r.purpose !== owner.purpose) throw invalid(`${w.label} was uploaded for a ${r.purpose}`);
      if (r.status === 'requested') throw invalid(`${w.label} has not finished uploading`);
      if (r.status === 'attached') throw invalid(`${w.label} is already used`);
      transitionMedia(r.status, 'attached');
    }
    // Re-checked under row locks: a concurrent use of the same upload loses here.
    if (!(await repo.attach(authorId, owner, wanted, now()))) throw invalid(`${wanted[0]!.label} is already used`);
  }

  return {
    async createUpload(viewer, input) {
      const at = now();
      await sweepUnfinished(at);
      const row = await repo.insert({
        id: randomUUID(),
        authorId: viewer.authorId,
        kind: input.kind,
        purpose: input.purpose,
        bytes: input.bytes,
        createdAt: at,
      });
      const { url, headers } = await objects.presignUpload(rawKey(row.id, row.kind), {
        contentType: CONTENT_TYPES[row.kind],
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
      const raw = rawKey(mediaId, row.kind);
      const body = await objects.get(raw);
      if (!body) return alreadyDone(mediaId, row.kind);

      let checked: Checked;
      try {
        checked = CHECKS[row.kind](body);
      } catch (err) {
        // Nothing we won't serve stays in storage; the row is swept with the other unfinished ones.
        await objects.delete(raw);
        throw err;
      }
      transitionMedia(row.status, 'ready');
      const stored = { contentType: CONTENT_TYPES[row.kind], cacheControl: MEDIA_CACHE_CONTROL };
      // Photos: the cleaned copy. Videos: the checked file itself, copied inside the store (no re-upload).
      if (checked.cleaned) await objects.put(finalKey(mediaId, row.kind), checked.cleaned, stored);
      else await objects.copy(raw, finalKey(mediaId, row.kind), stored);
      const ready = await repo.markReady(mediaId, checked.facts, now());
      await objects.delete(raw);
      return ready ? toReady(ready) : alreadyDone(mediaId, row.kind);
    },

    async importPhoto(authorId, owner, jpeg, at) {
      const { facts, cleaned } = checkPhoto(jpeg);
      if (!cleaned) throw new Error('A checked photo always has a cleaned copy');
      const row = await repo.insert({
        id: randomUUID(),
        authorId,
        kind: 'photo',
        purpose: owner.purpose,
        bytes: cleaned.length,
        createdAt: at,
      });
      await objects.put(finalKey(row.id, 'photo'), cleaned, {
        contentType: CONTENT_TYPES.photo,
        cacheControl: MEDIA_CACHE_CONTROL,
      });
      transitionMedia(row.status, 'ready');
      if (!(await repo.markReady(row.id, facts, at))) throw new Error('Imported photo was changed meanwhile');
      // A failure from here leaves a ready, unattached photo: swept (row and file) after a day.
      await attachChecked(authorId, owner, 'photo', [{ id: row.id, kind: 'photo', noun: 'photo', label: 'the photo' }]);
    },

    async attach(authorId, owner, mediaIds) {
      if (mediaIds.length === 0) return;
      if (new Set(mediaIds).size !== mediaIds.length) {
        throw new AppError('invalid', 'photoIds: each photo can be used once');
      }
      const wanted = mediaIds.map((id): Wanted => ({ id, kind: 'photo', noun: 'photo', label: 'this photo' }));
      await attachChecked(authorId, owner, 'photoIds', wanted);
    },

    async attachVideo(authorId, owner, { mediaId, posterId }) {
      if (mediaId === posterId) throw new AppError('invalid', 'video: the cover must be its own photo upload');
      // Position 0 the video, 1 its cover (`toAttached` tells them apart by kind).
      await attachChecked(authorId, owner, 'video', [
        { id: mediaId, kind: 'video', noun: 'video', label: 'the video' },
        { id: posterId, kind: 'photo', noun: 'cover', label: 'the cover' },
      ]);
    },

    async urlsFor(purpose, ownerIds) {
      const links = await repo.linksFor(purpose, ownerIds);
      return new Map([...links].map(([ownerId, linked]) => [ownerId, linked.map((m) => publicUrl(m.id, m.kind))]));
    },

    async attachedFor(purpose, ownerIds) {
      const out = new Map<string, AttachedMedia>();
      for (const [ownerId, linked] of await repo.linksFor(purpose, ownerIds)) {
        const attached = toAttached(linked);
        if (attached) out.set(ownerId, attached);
      }
      return out;
    },

    async deleteFor(owner) {
      const linked = (await repo.linksFor(owner.purpose, [owner.id])).get(owner.id) ?? [];
      if (linked.length === 0) return;
      // Files first: if this fails, the rows are still there to retry from.
      await Promise.all(
        linked.flatMap(({ id, kind }) => [objects.delete(finalKey(id, kind)), objects.delete(rawKey(id, kind))]),
      );
      await repo.deleteMany(linked.map((m) => m.id));
    },
  };
}
