import type { JoinRequestStatus } from '@circle/shared';
import { AppError } from '../../http/errors';

/**
 * Seat request lifecycle (docs/TECH.md → State machines → Seat request). One per (ride, rider).
 * Its own machine (not the Sports join request's): an accepted rider can leave.
 *
 *   requested → accepted | declined | withdrawn
 *   accepted → left                      (the rider leaves before departure; frees the seat)
 *   declined | withdrawn | left → requested   (ask again; the rides service also needs the ride `open`)
 *
 * Only the rides service changes a seat request, through `transitionSeatRequest()`.
 */
export const SEAT_REQUEST_TRANSITIONS: Readonly<Record<JoinRequestStatus, readonly JoinRequestStatus[]>> = {
  requested: ['accepted', 'declined', 'withdrawn'],
  accepted: ['left'],
  declined: ['requested'],
  withdrawn: ['requested'],
  left: ['requested'],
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
