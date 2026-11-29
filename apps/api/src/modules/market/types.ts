import type { Listing } from '@circle/shared';
import type { ListingStatus } from './listingState';

/** A listing as stored. The seller is a random author id, which never leaves the server. */
export interface ListingRecord {
  id: string;
  sellerAuthorId: string;
  title: string;
  pricePaise: number;
  category: Listing['category'];
  condition: Listing['condition'];
  details: string | null;
  photoLabels: string[];
  status: ListingStatus;
  createdAt: Date;
  soldAt: Date | null;
}

export type NewListing = Omit<ListingRecord, 'id' | 'status' | 'soldAt'>;

/** What the chat module may know about a listing (via `MarketService.getSummary`). */
export interface ListingSummary {
  id: string;
  title: string;
  pricePaise: number;
  status: ListingStatus;
  sellerAuthorId: string;
}
