import type { JoinRequestStatus } from '@circle/shared';
import { AppError } from '../../http/errors';

/**
 * Join request lifecycle (docs/TECH.md → State machines → Join request). One per (match, player).
 * Owned by the sports module; only the sports service changes it, through `transitionRequest()`.
 * The same shape as a ride's seat request (decision 34):
 *
 *   requested → accepted | declined | withdrawn
 *   accepted → left        (the player leaves before the start; frees the spot)
 *   accepted → removed     (the organizer removed the player; frees the spot)
 *   accepted → promoted    (the organizer left and this player, accepted first, is the organizer now)
 *   declined | withdrawn | left | promoted → requested   (ask again; the service also needs the game `recruiting`)
 *   removed: final (a removed player can never ask to join that game again)
 *
 * `declined` also covers the automatic decline when the organizer left (`declinedBecauseHostLeft`).
 */
export type { JoinRequestStatus };

export const REQUEST_TRANSITIONS: Readonly<Record<JoinRequestStatus, readonly JoinRequestStatus[]>> = {
  requested: ['accepted', 'declined', 'withdrawn'],
  accepted: ['left', 'removed', 'promoted'],
  declined: ['requested'],
  withdrawn: ['requested'],
  left: ['requested'],
  promoted: ['requested'],
  removed: [],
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
