import { describe, expect, it } from 'vitest';
import { AppError } from '../../http/errors';
import { canTransition, LISTING_TRANSITIONS, transition, type ListingStatus } from './listingState';

const ALL: ListingStatus[] = ['active', 'sold', 'withdrawn', 'expired'];

describe('listing state machine', () => {
  it.each([
    ['active', 'sold'],
    ['active', 'withdrawn'],
    ['active', 'expired'],
    ['expired', 'active'],
  ] as const)('allows %s → %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
    expect(transition(from, to)).toBe(to);
  });

  it('rejects every other transition with a conflict', () => {
    for (const from of ALL) {
      for (const to of ALL) {
        if (LISTING_TRANSITIONS[from].includes(to)) continue;
        expect(canTransition(from, to)).toBe(false);
        try {
          transition(from, to);
          expect.unreachable(`${from} → ${to} should throw`);
        } catch (err) {
          expect(err).toBeInstanceOf(AppError);
          expect((err as AppError).code).toBe('conflict');
        }
      }
    }
  });

  it('treats sold and withdrawn as final', () => {
    expect(LISTING_TRANSITIONS.sold).toEqual([]);
    expect(LISTING_TRANSITIONS.withdrawn).toEqual([]);
  });
});
