import type { LostItemRecord, NewLostItem } from './types';

/** Lost & Found items only; their photos belong to the media module. */
export interface LostFoundRepository {
  /** Inserts an `open` item. On a pg `Db`, joins the caller's unit of work (an item and its photo). */
  insert(item: NewLostItem): Promise<LostItemRecord>;
  findById(id: string): Promise<LostItemRecord | null>;
  /**
   * Candidates for the browse list, newest first: open ones posted after `postedSince`, resolved
   * ones resolved after `resolvedSince`. A pre-filter only; the service applies `isLostItemVisible`.
   */
  listBrowsable(postedSince: Date, resolvedSince: Date): Promise<LostItemRecord[]>;
  listByPoster(posterAuthorId: string): Promise<LostItemRecord[]>;
  /** `open → resolved` only if still open (no lost updates); null when missing or not open. */
  resolve(id: string, at: Date): Promise<LostItemRecord | null>;
  /**
   * Of `ids`, items over before `cutoff` (chat clean-up, decision 45): resolved before it, or
   * posted before `postedBefore` (expired by then).
   */
  endedAmong(ids: readonly string[], cutoff: Date, postedBefore: Date): Promise<string[]>;
}
