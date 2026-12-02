import type { MediaPurpose } from '@circle/shared';
import type { MediaStatus } from './mediaState';

/** A JPEG photo or an MP4 video (feed posts only). */
export type MediaKind = 'photo' | 'video';

/** A media row. The uploader is a random author id, which never leaves the server. */
export interface MediaRecord {
  id: string;
  authorId: string;
  kind: MediaKind;
  purpose: MediaPurpose;
  status: MediaStatus;
  /** The length the upload link was signed for. */
  bytes: number;
  /** Known once ready. */
  width: number | null;
  height: number | null;
  /** Videos only, known once ready (read from the file). */
  durationSec: number | null;
  createdAt: Date;
  readyAt: Date | null;
  attachedAt: Date | null;
}

export type NewMedia = Pick<MediaRecord, 'id' | 'authorId' | 'kind' | 'purpose' | 'bytes' | 'createdAt'>;

/** What `complete` learns from the file. */
export interface MediaFacts {
  width: number;
  height: number;
  /** Videos only; null for photos. */
  durationSec: number | null;
}

/** A media row as linked to its post or listing, in position order. */
export interface LinkedMedia {
  id: string;
  kind: MediaKind;
  durationSec: number | null;
}

/** What photos and videos belong to: a feed post, a Buy & Sell listing or a Lost & Found item (the purpose they were uploaded for). */
export interface MediaOwner {
  purpose: MediaPurpose;
  /** The post, listing or item id. */
  id: string;
}

/** What a post or listing shows: its photos in order, or one video and its cover. */
export type AttachedMedia =
  | { kind: 'photos'; urls: string[] }
  | { kind: 'video'; url: string; posterUrl: string; durationSec: number };

/**
 * Port for the modules whose posts, listings or items carry photos or a video (feed, market,
 * lostfound); the media service satisfies it. Media owns the media tables and the link tables
 * (`post_media`, `listing_photos`, `lost_photos`).
 */
export interface MediaAttacher {
  /**
   * Attaches ready photos, in order, to a new post or listing: each must be a `ready` photo,
   * uploaded by `authorId` for `owner.purpose`, not attached yet, and listed once; otherwise 400
   * `invalid` ("photoIds: …") and nothing changes. Joins the caller's unit of work, so the post or
   * listing and its photos are created together.
   */
  attach(authorId: string, owner: MediaOwner, mediaIds: readonly string[]): Promise<void>;
  /**
   * Attaches a ready video and its cover (a ready photo) to a new post: both uploaded by
   * `authorId` for posts, unused and different; otherwise 400 `invalid` ("video: …"). Linked at
   * position 0 (video) and 1 (cover). Joins the caller's unit of work, like `attach`.
   */
  attachVideo(authorId: string, owner: MediaOwner, video: { mediaId: string; posterId: string }): Promise<void>;
  /** Photo URLs (`/media/<id>.jpg`) per owner, in order, for those of `ownerIds` that have any. One query. */
  urlsFor(purpose: MediaPurpose, ownerIds: readonly string[]): Promise<Map<string, string[]>>;
  /** Photos or the video (with cover and duration) per owner, for those of `ownerIds` that have any. One query. */
  attachedFor(purpose: MediaPurpose, ownerIds: readonly string[]): Promise<Map<string, AttachedMedia>>;
  /** Deletes the owner's photos and video: the stored files first, then the rows (privacy: a deleted post keeps nothing). */
  deleteFor(owner: MediaOwner): Promise<void>;
}
