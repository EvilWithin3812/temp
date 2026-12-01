import { lostItemStatusAt, type LostItemStatus } from '@circle/shared';
import { AppError } from '../../http/errors';

/**
 * Lost & Found item lifecycle (docs/TECH.md → State machines → Lost item). Owned by the
 * lostfound module; only its service changes an item's status, and only through `transitionLostItem()`.
 *
 *   open → resolved   (the poster: "Got it back" / "Returned to owner")
 *   open → expired    (derived: 30 days after posting; never stored)
 *
 * `resolved` and `expired` are final. Resolved items stay visible for 3 days (`isLostItemVisible`).
 */
export type StoredLostStatus = 'open' | 'resolved';

export const LOST_ITEM_TRANSITIONS: Readonly<Record<LostItemStatus, readonly LostItemStatus[]>> = {
  open: ['resolved', 'expired'],
  resolved: [],
  expired: [],
};

export function canTransitionLostItem(from: LostItemStatus, to: LostItemStatus): boolean {
  return LOST_ITEM_TRANSITIONS[from].includes(to);
}

/** Returns `to`, or throws `conflict` for an illegal transition. */
export function transitionLostItem(from: LostItemStatus, to: LostItemStatus): LostItemStatus {
  if (!canTransitionLostItem(from, to)) {
    throw new AppError('conflict', from === 'expired' ? 'This post has expired' : `This post is already ${from}`);
  }
  return to;
}

/** The status people see: the stored status plus the 30-day expiry. */
export function statusAt(r: { status: StoredLostStatus; createdAt: Date }, now: Date): LostItemStatus {
  return lostItemStatusAt({ status: r.status, createdAt: r.createdAt.toISOString() }, now);
}
