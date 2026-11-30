import type { JoinRequestStatus } from '@circle/shared';
import { AppError } from '../../http/errors';

/**
 * Join request lifecycle (docs/TECH.md → State machines → Join request). One per (match, player).
 * Owned by the sports module; only the sports service changes it, through `transitionRequest()`.
 *
 *   requested → accepted | declined | withdrawn
 *   declined | withdrawn → requested   (ask again)
 *
 * `accepted` is final. `left` is a rides-only status (the shared `JoinRequestStatus` includes it):
 * sports never enters or leaves it, so every transition to or from `left` is a conflict here.
 */
export type { JoinRequestStatus };

export const REQUEST_TRANSITIONS: Readonly<Record<JoinRequestStatus, readonly JoinRequestStatus[]>> = {
  requested: ['accepted', 'declined', 'withdrawn'],
  declined: ['requested'],
  withdrawn: ['requested'],
  accepted: [],
  left: [], // rides only; unreachable in sports
};

export function canTransitionRequest(from: JoinRequestStatus, to: JoinRequestStatus): boolean {
  return REQUEST_TRANSITIONS[from].includes(to);
}

/** Returns `to`, or throws `conflict` for an illegal transition. */
export function transitionRequest(from: JoinRequestStatus, to: JoinRequestStatus): JoinRequestStatus {
  if (!canTransitionRequest(from, to)) {
    throw new AppError('conflict', `A join request can't go from ${from} to ${to}`);
  }
  return to;
}
