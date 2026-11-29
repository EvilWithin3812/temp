import { describe, expect, it } from 'vitest';
import { isListingVisible, SOLD_LISTING_VISIBLE_MS } from './market';

const now = new Date('2026-12-01T12:00:00Z');
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

describe('isListingVisible', () => {
  it('shows active listings', () => {
    expect(isListingVisible({ status: 'active' }, now)).toBe(true);
  });
  it('shows a sold listing for 3 days after it was marked sold', () => {
    expect(isListingVisible({ status: 'sold', soldAt: ago(SOLD_LISTING_VISIBLE_MS - 60_000) }, now)).toBe(true);
  });
  it('hides a sold listing once 3 days have passed', () => {
    expect(isListingVisible({ status: 'sold', soldAt: ago(SOLD_LISTING_VISIBLE_MS) }, now)).toBe(false);
  });
  it('hides a sold listing with no sold time, and withdrawn or expired ones', () => {
    expect(isListingVisible({ status: 'sold' }, now)).toBe(false);
    expect(isListingVisible({ status: 'withdrawn' }, now)).toBe(false);
    expect(isListingVisible({ status: 'expired' }, now)).toBe(false);
  });
});
