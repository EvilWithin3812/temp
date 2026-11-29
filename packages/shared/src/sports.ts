import { z } from 'zod';
import type { Match } from './explore';

/**
 * Join request: requested → accepted / declined / withdrawn. One per (match, player).
 * Only the organizer accepts or declines; only the player withdraws (while `requested`).
 * Accepting fills one spot; it's refused (conflict) when the match is no longer recruiting.
 * A player can request again after `declined` or `withdrawn`. Owned by the sports module.
 */
export const joinRequestStatus = z.enum(['requested', 'accepted', 'declined', 'withdrawn']);
export type JoinRequestStatus = z.infer<typeof joinRequestStatus>;

export const joinRequest = z.object({
  id: z.string(),
  status: joinRequestStatus,
});
export type JoinRequest = z.infer<typeof joinRequest>;

/** Spots still open. */
export const playersNeeded = (m: Pick<Match, 'playersTotal' | 'playersIn'>) => Math.max(0, m.playersTotal - m.playersIn);

/**
 * Sports list order: recruiting matches first (soonest first), then full ones at the bottom
 * (soonest first). The API and the mock both sort with this.
 */
export function compareMatches(a: Pick<Match, 'status' | 'startsAt'>, b: Pick<Match, 'status' | 'startsAt'>): number {
  const rank = (m: Pick<Match, 'status'>) => (m.status === 'recruiting' ? 0 : 1);
  return rank(a) - rank(b) || a.startsAt.localeCompare(b.startsAt);
}

/** Matches that started more than this long ago drop out of the Sports list. */
export const MATCH_LIST_GRACE_MS = 2 * 60 * 60 * 1000;
