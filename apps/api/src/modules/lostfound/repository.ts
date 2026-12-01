import type { LostItemRecord, NewLostItem } from './types';

export interface LostFoundRepository {
  /** Inserts an `open` item. */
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
  /** Stores (or replaces) the item's photo. */
  putPhoto(itemId: string, jpeg: Buffer, at: Date): Promise<void>;
  getPhoto(itemId: string): Promise<Buffer | null>;
}
