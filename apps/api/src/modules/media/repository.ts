import type { MediaPurpose } from '@circle/shared';
import type { LinkedMedia, MediaFacts, MediaKind, MediaOwner, MediaRecord, NewMedia } from './types';

export interface MediaRepository {
  /** Inserts a `requested` row. */
  insert(media: NewMedia): Promise<MediaRecord>;
  findById(id: string): Promise<MediaRecord | null>;
  findByIds(ids: readonly string[]): Promise<MediaRecord[]>;
  /** Deletes every `requested` row created before `before`; returns their ids and kinds (for the raw files). */
  /** Deletes uploads never attached (`requested` or `ready`) created before `before`; returns what to delete from storage. */
  deleteUnattachedBefore(before: Date): Promise<{ id: string; kind: MediaKind; status: 'requested' | 'ready' }[]>;
  /** `requested → ready` with what the file showed, only if still requested (no lost updates); null otherwise. */
  markReady(id: string, facts: MediaFacts, at: Date): Promise<MediaRecord | null>;
  /**
   * `ready → attached` for all of `items` and links them to the owner in that order, in one
   * transaction (joining the caller's) under row locks. Only if every one is still ready, of the
   * given kind, the author's and for that purpose; otherwise false and nothing changes.
   */
  attach(
    authorId: string,
    owner: MediaOwner,
    items: readonly { id: string; kind: MediaKind }[],
    at: Date,
  ): Promise<boolean>;
  /** Linked media per owner, in position order, for those of `ownerIds` that have any. */
  linksFor(purpose: MediaPurpose, ownerIds: readonly string[]): Promise<Map<string, LinkedMedia[]>>;
  /** Deletes the rows (and their links). */
  deleteMany(ids: readonly string[]): Promise<void>;
}
