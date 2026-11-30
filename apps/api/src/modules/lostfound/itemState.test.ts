import { LOST_ITEM_MAX_AGE_MS } from '@circle/shared';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../http/errors';
import { canTransitionLostItem, LOST_ITEM_TRANSITIONS, statusAt, transitionLostItem } from './itemState';

describe('lost item state machine', () => {
  it('only an open item can be resolved or expire', () => {
    expect(LOST_ITEM_TRANSITIONS).toEqual({ open: ['resolved', 'expired'], resolved: [], expired: [] });
    expect(canTransitionLostItem('open', 'resolved')).toBe(true);
    expect(canTransitionLostItem('resolved', 'open')).toBe(false);
  });

  it('throws conflict for illegal transitions', () => {
    expect(() => transitionLostItem('resolved', 'resolved')).toThrow(AppError);
    expect(() => transitionLostItem('expired', 'resolved')).toThrow('This post has expired');
  });

  it('reads an open item as expired 30 days after posting', () => {
    const createdAt = new Date('2026-11-01T00:00:00Z');
    expect(statusAt({ status: 'open', createdAt }, new Date(createdAt.getTime() + LOST_ITEM_MAX_AGE_MS))).toBe('open');
    expect(statusAt({ status: 'open', createdAt }, new Date(createdAt.getTime() + LOST_ITEM_MAX_AGE_MS + 1))).toBe('expired');
    expect(statusAt({ status: 'resolved', createdAt }, new Date('2027-06-01T00:00:00Z'))).toBe('resolved');
  });
});
