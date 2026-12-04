import type { ListingStatus } from './listingState';
import type { ListingRecord, NewListing } from './types';

export interface MarketRepository {
  /** Inserts an `active` listing. */
  insert(listing: NewListing): Promise<ListingRecord>;
  findById(id: string): Promise<ListingRecord | null>;
  listBySeller(sellerAuthorId: string): Promise<ListingRecord[]>;
  /**
   * Candidates for the browse list, newest first: active ones, plus sold ones sold after
   * `soldSince`. A pre-filter only; the service applies `isListingVisible` as the rule.
   */
  listBrowsable(soldSince: Date): Promise<ListingRecord[]>;
  /**
   * Sets the status only if it is still `from` (no lost updates). Returns the updated row,
   * or null when the listing is missing or its status changed meanwhile.
   */
  updateStatus(id: string, from: ListingStatus, to: ListingStatus, soldAt: Date | null): Promise<ListingRecord | null>;
  /** Of `ids`, listings sold before `cutoff` (chat clean-up, decision 45). */
  soldBefore(ids: readonly string[], cutoff: Date): Promise<string[]>;
}
