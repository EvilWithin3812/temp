import type { JoinRequestStatus } from '@circle/shared';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../http/errors';
import { canTransitionSeatRequest, SEAT_REQUEST_TRANSITIONS, transitionSeatRequest } from './requestState';

const ALL: JoinRequestStatus[] = ['requested', 'accepted', 'declined', 'withdrawn', 'left'];

describe('seat request state machine', () => {
  it.each([
    ['requested', 'accepted'],
    ['requested', 'declined'],
    ['requested', 'withdrawn'],
    ['accepted', 'left'],
    ['declined', 'requested'],
    ['withdrawn', 'requested'],
    ['left', 'requested'],
  ] as const)('allows %s → %s', (from, to) => {
    expect(canTransitionSeatRequest(from, to)).toBe(true);
    expect(transitionSeatRequest(from, to)).toBe(to);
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
    expect(rejected).toBe(ALL.length * ALL.length - 7);
    expect(canTransitionSeatRequest('requested', 'left')).toBe(false);
  });
});
