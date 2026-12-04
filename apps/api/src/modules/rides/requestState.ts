import type { JoinRequestStatus } from '@circle/shared';
import { AppError } from '../../http/errors';

/**
 * Seat request lifecycle (docs/TECH.md → State machines → Seat request). One per (ride, rider).
 * Its own machine (not the Sports join request's): an accepted rider can leave, be removed, or
 * become the host.
 *
 *   requested → accepted | declined | withdrawn
 *   accepted → left        (the rider leaves before departure; frees the seat)
 *   accepted → removed     (the host removed the rider; frees the seat)
 *   accepted → promoted    (the host left and this rider, accepted first, is the host now)
 *   declined | withdrawn | left | promoted → requested   (ask again; the rides service also needs the ride `open`)
 *   removed: final (a removed rider can never ask for a seat in that ride again)
 *
 * `declined` also covers the automatic declines: the ride filled up (`declinedBecauseFull`) or
 * the host left (`declinedBecauseHostLeft`). Only the rides service changes a seat request,
 * through `transitionSeatRequest()`.
 */
export const SEAT_REQUEST_TRANSITIONS: Readonly<Record<JoinRequestStatus, readonly JoinRequestStatus[]>> = {
  requested: ['accepted', 'declined', 'withdrawn'],
  accepted: ['left', 'removed', 'promoted'],
  declined: ['requested'],
  withdrawn: ['requested'],
  left: ['requested'],
  promoted: ['requested'],
  removed: [],
};

export function canTransitionSeatRequest(from: JoinRequestStatus, to: JoinRequestStatus): boolean {
  return SEAT_REQUEST_TRANSITIONS[from].includes(to);
}

/** Returns `to`, or throws `conflict` for an illegal transition. */
export function transitionSeatRequest(from: JoinRequestStatus, to: JoinRequestStatus): JoinRequestStatus {
  if (!canTransitionSeatRequest(from, to)) {
    throw new AppError('conflict', `A seat request can't go from ${from} to ${to}`);
  }
  return to;
}
