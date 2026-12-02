import { joinRequestStatus } from '@circle/shared';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../http/errors';
import { canTransitionSeatRequest, SEAT_REQUEST_TRANSITIONS, transitionSeatRequest } from './requestState';

const ALL = joinRequestStatus.options;
const ALLOWED = [
  ['requested', 'accepted'],
  ['requested', 'declined'],
  ['requested', 'withdrawn'],
  ['accepted', 'left'],
  ['accepted', 'removed'],
  ['accepted', 'promoted'],
  ['declined', 'requested'],
  ['withdrawn', 'requested'],
  ['left', 'requested'],
  ['promoted', 'requested'],
] as const;

describe('seat request state machine', () => {
  it.each(ALLOWED)('allows %s → %s', (from, to) => {
    expect(canTransitionSeatRequest(from, to)).toBe(true);
    expect(transitionSeatRequest(from, to)).toBe(to);
  });

  it('covers every status', () => {
    expect(Object.keys(SEAT_REQUEST_TRANSITIONS).sort()).toEqual([...ALL].sort());
  });

  it('rejects every other transition with a conflict (requested → left included)', () => {
    let rejected = 0;
    for (const from of ALL) {
      for (const to of ALL) {
        if (SEAT_REQUEST_TRANSITIONS[from].includes(to)) continue;
        expect(canTransitionSeatRequest(from, to)).toBe(false);
        try {
          transitionSeatRequest(from, to);
          expect.unreachable(`${from} → ${to} should throw`);
        } catch (err) {
          expect(err).toBeInstanceOf(AppError);
          expect((err as AppError).code).toBe('conflict');
        }
        rejected++;
      }
    }
    expect(rejected).toBe(ALL.length * ALL.length - ALLOWED.length);
    expect(canTransitionSeatRequest('requested', 'left')).toBe(false);
    expect(canTransitionSeatRequest('requested', 'removed')).toBe(false);
    expect(canTransitionSeatRequest('declined', 'promoted')).toBe(false);
  });

  it('removed is final: a removed rider can never ask again', () => {
    expect(SEAT_REQUEST_TRANSITIONS.removed).toEqual([]);
    expect(canTransitionSeatRequest('removed', 'requested')).toBe(false);
  });
});
