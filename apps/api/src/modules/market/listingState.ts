import type { Listing } from '@circle/shared';
import { AppError } from '../../http/errors';

/**
 * Listing lifecycle (docs/TECH.md → State machines → Listing). Owned by the market module;
 * only the market service changes a listing's status, and only through `transition()`.
 *
 *   active → sold | withdrawn | expired
 *   expired → active   (relist)
 *
 * `sold` and `withdrawn` are final. Sold listings stay visible for 3 days (`isListingVisible`).
 */
export type ListingStatus = Listing['status'];

export const LISTING_TRANSITIONS: Readonly<Record<ListingStatus, readonly ListingStatus[]>> = {
  active: ['sold', 'withdrawn', 'expired'],
  expired: ['active'],
  sold: [],
  withdrawn: [],
};

export function canTransition(from: ListingStatus, to: ListingStatus): boolean {
  return LISTING_TRANSITIONS[from].includes(to);
}

/** Returns `to`, or throws `conflict` for an illegal transition. */
export function transition(from: ListingStatus, to: ListingStatus): ListingStatus {
  if (!canTransition(from, to)) {
    throw new AppError('conflict', `A listing can't go from ${from} to ${to}`);
  }
  return to;
}
