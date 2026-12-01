import type { MatchStatus } from '@circle/shared';
import { AppError } from '../../http/errors';

/**
 * Match lifecycle (docs/TECH.md → State machines → Match). Owned by the sports module; only the
 * sports service changes a match's status, and only through `transitionMatch()`.
 *
 *   recruiting ⇄ full      (full when accepted players fill playersTotal)
 *   recruiting | full → played | cancelled
 *
 * `played` and `cancelled` are final.
 */
export type { MatchStatus };

export const MATCH_TRANSITIONS: Readonly<Record<MatchStatus, readonly MatchStatus[]>> = {
  recruiting: ['full', 'played', 'cancelled'],
  full: ['recruiting', 'played', 'cancelled'],
  played: [],
  cancelled: [],
};

export function canTransitionMatch(from: MatchStatus, to: MatchStatus): boolean {
  return MATCH_TRANSITIONS[from].includes(to);
}

/** Returns `to`, or throws `conflict` for an illegal transition. */
export function transitionMatch(from: MatchStatus, to: MatchStatus): MatchStatus {
  if (!canTransitionMatch(from, to)) throw new AppError('conflict', `A match can't go from ${from} to ${to}`);
  return to;
}
