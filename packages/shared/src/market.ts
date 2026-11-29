import type { Listing } from './explore';

/** How long a sold listing keeps showing (as SOLD) before it disappears for everyone. */
export const SOLD_LISTING_VISIBLE_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Whether a listing shows in Buy & Sell. The one rule both the backend and the mock use:
 * active → shown; sold → shown as SOLD until 3 days after `soldAt`; withdrawn / expired → hidden.
 */
export function isListingVisible(l: Pick<Listing, 'status' | 'soldAt'>, now: Date): boolean {
  if (l.status === 'active') return true;
  if (l.status !== 'sold' || !l.soldAt) return false;
  return now.getTime() - new Date(l.soldAt).getTime() < SOLD_LISTING_VISIBLE_MS;
}
