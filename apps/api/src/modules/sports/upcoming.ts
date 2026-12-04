import { MATCH_LIST_GRACE_MS } from '@circle/shared';
import type { MatchRecord } from './types';

/** A game's group chat stays in my chat list until this long after the start (read-only by then). */
export const MATCH_CHAT_HISTORY_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * "Upcoming": recruiting or full, and starting less than `MATCH_LIST_GRACE_MS` before `at`. Listed
 * in Sports, and its group chat can be written in.
 */
export function isUpcoming(m: Pick<MatchRecord, 'status' | 'startsAt'>, at: Date): boolean {
  return (m.status === 'recruiting' || m.status === 'full') && m.startsAt.getTime() > at.getTime() - MATCH_LIST_GRACE_MS;
}
