import { rideStatus, type RideStatus } from '@circle/shared';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../http/errors';
import { canTransitionRide, RIDE_TRANSITIONS, transitionRide } from './rideState';
import { canTransitionSeatRequest, transitionSeatRequest } from './requestState';

describe('ride state machine', () => {
  const allowed: Array<[RideStatus, RideStatus]> = [
    ['open', 'full'],
    ['full', 'open'],
    ['open', 'closed'],
    ['full', 'closed'],
    ['closed', 'open'],
    ['closed', 'full'],
    ['open', 'cancelled'],
    ['full', 'cancelled'],
    ['closed', 'cancelled'],
    ['open', 'completed'],
    ['full', 'completed'],
    ['closed', 'completed'],
  ];

  it('covers every status', () => {
    expect(Object.keys(RIDE_TRANSITIONS).sort()).toEqual([...rideStatus.options].sort());
  });

  it('allows exactly the documented transitions', () => {
    for (const from of rideStatus.options) {
      for (const to of rideStatus.options) {
        const ok = allowed.some(([a, b]) => a === from && b === to);
        expect(canTransitionRide(from, to), `${from} → ${to}`).toBe(ok);
      }
    }
  });

  it('cancelled and completed are final', () => {
    expect(RIDE_TRANSITIONS.cancelled).toEqual([]);
    expect(RIDE_TRANSITIONS.completed).toEqual([]);
  });

  it('an illegal transition is a conflict', () => {
    expect(transitionRide('open', 'full')).toBe('full');
    expect(() => transitionRide('cancelled', 'open')).toThrow(AppError);
    try {
      transitionRide('completed', 'open');
    } catch (err) {
      expect((err as AppError).code).toBe('conflict');
    }
  });
});

describe('seat request state machine (the join request machine)', () => {
  it('requested → accepted | declined | withdrawn; declined | withdrawn → requested', () => {
    expect(canTransitionSeatRequest('requested', 'accepted')).toBe(true);
    expect(canTransitionSeatRequest('requested', 'declined')).toBe(true);
    expect(canTransitionSeatRequest('requested', 'withdrawn')).toBe(true);
    expect(canTransitionSeatRequest('declined', 'requested')).toBe(true);
    expect(canTransitionSeatRequest('withdrawn', 'requested')).toBe(true);
    expect(canTransitionSeatRequest('accepted', 'withdrawn')).toBe(false);
    expect(canTransitionSeatRequest('declined', 'accepted')).toBe(false);
    expect(() => transitionSeatRequest('accepted', 'declined')).toThrow(AppError);
  });
});
