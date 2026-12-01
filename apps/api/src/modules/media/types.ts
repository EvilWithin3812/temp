import type { MediaPurpose } from '@circle/shared';
import type { MediaStatus } from './mediaState';

/** A media row. The uploader is a random author id, which never leaves the server. */
export interface MediaRecord {
  id: string;
  authorId: string;
  purpose: MediaPurpose;
  status: MediaStatus;
  /** The length the upload link was signed for. */
  bytes: number;
  /** Known once ready. */
  width: number | null;
  height: number | null;
  createdAt: Date;
  readyAt: Date | null;
  attachedAt: Date | null;
}

export type NewMedia = Pick<MediaRecord, 'id' | 'authorId' | 'purpose' | 'bytes' | 'createdAt'>;

/** What photos belong to: a feed post or a Buy & Sell listing (the purpose they were uploaded for). */
export interface MediaOwner {
  purpose: MediaPurpose;
  /** The post or listing id. */
  id: string;
}

/**
 * Port for the modules whose posts or listings carry photos (feed, market); the media service
 * satisfies it. Media owns the media tables and the link tables (`post_media`, `listing_photos`).
 */
export interface MediaAttacher {
  /**
   * Attaches ready photos, in order, to a new post or listing: each must be `ready`, uploaded by
   * `authorId` for `owner.purpose`, not attached yet, and listed once; otherwise 400 `invalid`
   * ("photoIds: …") and nothing changes. Joins the caller's unit of work, so the post or listing
   * and its photos are created together.
   */
  attach(authorId: string, owner: MediaOwner, mediaIds: readonly string[]): Promise<void>;
  /** Photo URLs (`/media/<id>.jpg`) per owner, in order, for those of `ownerIds` that have any. One query. */
  urlsFor(purpose: MediaPurpose, ownerIds: readonly string[]): Promise<Map<string, string[]>>;
  /** Deletes the owner's photos: the stored files first, then the rows (privacy: a deleted post keeps nothing). */
  deleteFor(owner: MediaOwner): Promise<void>;
}
