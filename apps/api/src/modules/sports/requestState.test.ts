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
    ['declined', 'requested'],
    ['withdrawn', 'requested'],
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

  it('treats accepted as final', () => {
    expect(REQUEST_TRANSITIONS.accepted).toEqual([]);
  });

  it.each(['left', 'removed', 'promoted'] as const)('never uses the rides-only `%s` status', (status) => {
    expect(canTransitionRequest('accepted', status)).toBe(false);
    expect(canTransitionRequest(status, 'requested')).toBe(false);
    expect(Object.values(REQUEST_TRANSITIONS).some((to) => to.includes(status))).toBe(false);
    expect(REQUEST_TRANSITIONS[status]).toEqual([]);
  });

  it('never uses the rides-only `left` status (throws)', () => {
    expect(canTransitionRequest('accepted', 'left')).toBe(false);
    expect(canTransitionRequest('left', 'requested')).toBe(false);
    expect(() => transitionRequest('accepted', 'left')).toThrow(AppError);
    expect(Object.values(REQUEST_TRANSITIONS).some((to) => to.includes('left'))).toBe(false);
    expect(REQUEST_TRANSITIONS.left).toEqual([]);
  });
});
