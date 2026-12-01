import type { MediaPurpose } from '@circle/shared';
import type { MediaOwner, MediaRecord, NewMedia } from './types';

export interface MediaRepository {
  /** Inserts a `requested` row. */
  insert(media: NewMedia): Promise<MediaRecord>;
  findById(id: string): Promise<MediaRecord | null>;
  findByIds(ids: readonly string[]): Promise<MediaRecord[]>;
  /** Deletes every `requested` row created before `before`; returns their ids. */
  deleteRequestedBefore(before: Date): Promise<string[]>;
  /** `requested → ready` with the photo's size, only if still requested (no lost updates); null otherwise. */
  markReady(id: string, size: { width: number; height: number }, at: Date): Promise<MediaRecord | null>;
  /**
   * `ready → attached` for all of `mediaIds` and links them to the owner in that order, in one
   * transaction (joining the caller's) under row locks. Only if every one is still ready, the
   * author's and for that purpose; otherwise false and nothing changes.
   */
  attach(authorId: string, owner: MediaOwner, mediaIds: readonly string[], at: Date): Promise<boolean>;
  /** Media ids per owner, in position order, for those of `ownerIds` that have any. */
  idsFor(purpose: MediaPurpose, ownerIds: readonly string[]): Promise<Map<string, string[]>>;
  /** Deletes the rows (and their links). */
  deleteMany(ids: readonly string[]): Promise<void>;
}
