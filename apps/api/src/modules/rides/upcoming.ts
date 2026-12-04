import { CHAT_KEEP_AFTER_PLAN_MS } from '@circle/shared';
import type { RideRecord } from './types';

/** Rides more than this long past departure drop out of the list (docs/TECH.md → Ride). */
export const RIDE_LIST_GRACE_MS = 2 * 60 * 60 * 1000;

/** A ride's group chat stays in my chat list until this long after departure (read-only by then). */
export const RIDE_CHAT_HISTORY_MS = CHAT_KEEP_AFTER_PLAN_MS; // erased then (decision 45)

/**
 * "Upcoming": open, full or closed, and departing less than `RIDE_LIST_GRACE_MS` before `at`. Listed
 * in Rides, and its group chat can be written in.
 */
export function isUpcoming(r: Pick<RideRecord, 'status' | 'departAt'>, at: Date): boolean {
  return (
    (r.status === 'open' || r.status === 'full' || r.status === 'closed') &&
    r.departAt.getTime() > at.getTime() - RIDE_LIST_GRACE_MS
  );
}
