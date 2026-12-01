import type { MatchStatus } from '@circle/shared';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../http/errors';
import { canTransitionMatch, MATCH_TRANSITIONS, transitionMatch } from './matchState';

const ALL: MatchStatus[] = ['recruiting', 'full', 'played', 'cancelled'];

describe('match state machine', () => {
  it.each([
    ['recruiting', 'full'],
    ['full', 'recruiting'],
    ['recruiting', 'played'],
    ['full', 'played'],
    ['recruiting', 'cancelled'],
    ['full', 'cancelled'],
  ] as const)('allows %s → %s', (from, to) => {
    expect(canTransitionMatch(from, to)).toBe(true);
    expect(transitionMatch(from, to)).toBe(to);
  });

  it('rejects every other transition with a conflict', () => {
    for (const from of ALL) {
      for (const to of ALL) {
        if (MATCH_TRANSITIONS[from].includes(to)) continue;
        expect(canTransitionMatch(from, to)).toBe(false);
        try {
          transitionMatch(from, to);
          expect.unreachable(`${from} → ${to} should throw`);
        } catch (err) {
          expect(err).toBeInstanceOf(AppError);
          expect((err as AppError).code).toBe('conflict');
        }
      }
    }
  });

  it('treats played and cancelled as final', () => {
    expect(MATCH_TRANSITIONS.played).toEqual([]);
    expect(MATCH_TRANSITIONS.cancelled).toEqual([]);
  });
});
