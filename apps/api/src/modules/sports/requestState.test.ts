import type { JoinRequestStatus } from '@circle/shared';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../http/errors';
import { canTransitionRequest, REQUEST_TRANSITIONS, transitionRequest } from './requestState';

const ALL: JoinRequestStatus[] = ['requested', 'accepted', 'declined', 'withdrawn', 'left', 'removed', 'promoted'];

describe('join request state machine', () => {
  it.each([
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
  ] as const)('allows %s → %s', (from, to) => {
    expect(canTransitionRequest(from, to)).toBe(true);
    expect(transitionRequest(from, to)).toBe(to);
  });

  it('rejects every other transition with a conflict', () => {
    for (const from of ALL) {
      for (const to of ALL) {
        if (REQUEST_TRANSITIONS[from].includes(to)) continue;
        expect(canTransitionRequest(from, to)).toBe(false);
        try {
          transitionRequest(from, to);
          expect.unreachable(`${from} → ${to} should throw`);
        } catch (err) {
          expect(err).toBeInstanceOf(AppError);
          expect((err as AppError).code).toBe('conflict');
        }
      }
    }
  });

  it('treats removed as final: a removed player can never ask again', () => {
    expect(REQUEST_TRANSITIONS.removed).toEqual([]);
  });
});
