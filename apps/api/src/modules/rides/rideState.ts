import type { RideStatus } from '@circle/shared';
import { AppError } from '../../http/errors';

/**
 * Ride lifecycle (docs/TECH.md → State machines → Ride). Owned by the rides module; only the
 * rides service changes a ride's status, and only through `transitionRide()`.
 *
 *   open ⇄ full            (full when the owner + accepted riders fill seatsTotal)
 *   open | full ⇄ closed   (the owner stops / resumes taking riders)
 *   open | full | closed → cancelled (owner) | completed (time passed)
 *
 * `cancelled` and `completed` are final.
 */
export type { RideStatus };

export const RIDE_TRANSITIONS: Readonly<Record<RideStatus, readonly RideStatus[]>> = {
  open: ['full', 'closed', 'cancelled', 'completed'],
  full: ['open', 'closed', 'cancelled', 'completed'],
  closed: ['open', 'full', 'cancelled', 'completed'],
  cancelled: [],
  completed: [],
};

export function canTransitionRide(from: RideStatus, to: RideStatus): boolean {
  return RIDE_TRANSITIONS[from].includes(to);
}

/** Returns `to`, or throws `conflict` for an illegal transition. */
export function transitionRide(from: RideStatus, to: RideStatus): RideStatus {
  if (!canTransitionRide(from, to)) throw new AppError('conflict', `A ride can't go from ${from} to ${to}`);
  return to;
}
