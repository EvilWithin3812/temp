import { z } from 'zod';
import type { Match } from './explore';

/**
 * Join request (shared by sports and rides): requested → accepted / declined / withdrawn.
 * One per (match, player) or (ride, rider). Only the organizer (host) accepts or declines; only the
 * player withdraws (while `requested`). An accepted player can leave before the start (`left`), be
 * removed by the organizer (`removed`, final: they can't ask again), or become the organizer when
 * the organizer leaves (`promoted`). After `declined`, `withdrawn`, `left` or `promoted` they can
 * ask again while the game (ride) takes players. Accepting the last spot makes it full: rides
 * decline the other waiting requests automatically (`declinedBecauseFull`).
 */
export const joinRequestStatus = z.enum(['requested', 'accepted', 'declined', 'withdrawn', 'left', 'removed', 'promoted']);
export type JoinRequestStatus = z.infer<typeof joinRequestStatus>;

export const joinRequest = z.object({
  id: z.string(),
  status: joinRequestStatus,
  /** True when it was declined automatically because the ride filled up (rides only). */
  declinedBecauseFull: z.boolean().optional(),
  /** True when it was declined automatically because the host (organizer) left. Ask again: it goes to the new host. */
  declinedBecauseHostLeft: z.boolean().optional(),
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
