import { playersNeeded, type Match } from '@circle/shared';
import { clock, dayLabel } from '../../lib/format';

/**
 * What a student can do with a match card, derived (never stored) from the Match state machine
 * (recruiting ⇄ full → played; → cancelled) and my side of its join request
 * (none / requested / accepted / declined; both owned by the sports module).
 *
 * - `yours`: my own match; requests arrive in Messages.
 * - `join`: "I'm in" (files a request and opens the DM with the organizer).
 * - `requested` / `accepted`: open that DM ("Requested" / "You're in").
 * - `ask_again`: declined, but the match is still recruiting.
 * - `message`: the match is full and I'm not in it: I can still message the organizer.
 * - `played` / `cancelled`: muted labels.
 */
export type MatchAction = 'yours' | 'join' | 'requested' | 'accepted' | 'ask_again' | 'message' | 'played' | 'cancelled';

export function matchAction(m: Pick<Match, 'status' | 'isMine' | 'myRequest'>): MatchAction {
  if (m.status === 'cancelled') return 'cancelled';
  if (m.status === 'played') return 'played';
  if (m.isMine) return 'yours';
  switch (m.myRequest) {
    case 'accepted':
      return 'accepted';
    case 'requested':
      return 'requested';
    case 'declined':
      return m.status === 'recruiting' ? 'ask_again' : 'message';
    case 'none':
    case 'removed': // rides only: never on a match
      return m.status === 'recruiting' ? 'join' : 'message';
  }
}

/** "Need 2", or "Full" once the match is full or every spot is taken. */
export function needLabel(m: Pick<Match, 'playersTotal' | 'playersIn' | 'status'>): string {
  const need = playersNeeded(m);
  return m.status === 'full' || need === 0 ? 'Full' : `Need ${need}`;
}

/** "Today 7:00 PM", "Tomorrow 6:30 AM", "Sat 5 Dec 4:00 PM". */
export const matchTime = (iso: string, now: Date = new Date()) => `${dayLabel(iso, now)} ${clock(iso)}`;
