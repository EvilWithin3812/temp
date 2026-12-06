import { playersNeeded, type Match } from '@circle/shared';
import { clock, dayLabel } from '../../lib/format';

/**
 * What a student can do with a match card, derived (never stored) from the Match state machine
 * (recruiting ⇄ full → played; → cancelled) and my side of its join request
 * (none / requested / accepted / declined / removed; left, withdrawn and promoted show as none;
 * both owned by the sports module).
 *
 * - `yours`: I organize it; requests arrive in Messages, and the group chat is mine to open.
 * - `join`: "I'm in" (files a request and opens the DM with the organizer).
 * - `requested`: open that DM ("Requested").
 * - `accepted`: I'm in: open the group chat (or the DM with the organizer).
 * - `removed`: the organizer removed me. Final: no way to ask again.
 * - `ask_again`: declined, but the match is still recruiting.
 * - `message`: the match is full and I'm not in it: I can still message the organizer.
 * - `played` / `cancelled`: muted labels. `played` also once the start time has passed (the server
 *   never stores it), unless I'm in the game or asked to join.
 */
export type MatchAction = 'yours' | 'join' | 'requested' | 'accepted' | 'removed' | 'ask_again' | 'message' | 'played' | 'cancelled';

export function matchAction(m: Pick<Match, 'status' | 'isMine' | 'myRequest' | 'startsAt'>, now: Date = new Date()): MatchAction {
  if (m.status === 'cancelled') return 'cancelled';
  if (m.status === 'played') return 'played';
  if (m.isMine) return 'yours';
  // Opened late (an old shared link): it has started, so no joining or asking again.
  const started = new Date(m.startsAt).getTime() <= now.getTime();
  if (started && m.myRequest !== 'accepted' && m.myRequest !== 'requested' && m.myRequest !== 'removed') return 'played';
  switch (m.myRequest) {
    case 'accepted':
      return 'accepted';
    case 'requested':
      return 'requested';
    case 'declined':
      return m.status === 'recruiting' ? 'ask_again' : 'message';
    case 'removed':
      return 'removed';
    case 'none':
      return m.status === 'recruiting' ? 'join' : 'message';
  }
}

/**
 * The line at the top of a game's page when it takes no new players (started, cancelled, full), so
 * someone arriving from a shared link sees it at once; null otherwise.
 */
export function matchNotice(m: Pick<Match, 'status' | 'isMine' | 'myRequest' | 'startsAt'>, now: Date = new Date()): string | null {
  switch (matchAction(m, now)) {
    case 'played':
      return 'This game has already started.';
    case 'cancelled':
      return 'This game was cancelled.';
    case 'message':
      return 'This game is full. Every spot is taken.';
    default:
      return null;
  }
}

/** "Need 2", or "Full" once the match is full or every spot is taken. */
export function needLabel(m: Pick<Match, 'playersTotal' | 'playersIn' | 'status'>): string {
  const need = playersNeeded(m);
  return m.status === 'full' || need === 0 ? 'Full' : `Need ${need}`;
}

/** "Today 7:00 PM", "Tomorrow 6:30 AM", "Sat 5 Dec 4:00 PM". */
export const matchTime = (iso: string, now: Date = new Date()) => `${dayLabel(iso, now)} ${clock(iso)}`;

/** A game's page (`/games/:id`). */
export const gamePath = (matchId: string) => `/games/${encodeURIComponent(matchId)}`;

/** A game's group chat (`/games/:id/chat`). Members only: the organizer and accepted players. */
export const gameChatPath = (matchId: string) => `${gamePath(matchId)}/chat`;

/**
 * Whether I can leave this game: I'm in it (the organizer, or an accepted player: accepted → left)
 * and it's recruiting or full and hasn't started. The same rule lets the organizer remove a player.
 * Works for a Match and for a match DM subject.
 */
export function canLeaveMatch(
  m: { status: Match['status']; startsAt: string; inGame: boolean },
  now: Date = new Date(),
): boolean {
  if (!m.inGame || (m.status !== 'recruiting' && m.status !== 'full')) return false;
  return new Date(m.startsAt).getTime() > now.getTime();
}

/**
 * Who becomes the organizer if the organizer leaves: the player accepted first (`members[1]`), or
 * null when nobody else is in it (the game is then cancelled).
 */
export const nextOrganizerName = (m: Pick<Match, 'members'>): string | null => m.members.find((x) => !x.isOrganizer)?.name ?? null;

/** "+1 friend", "+3 friends": players the organizer brings without the app. Empty when none. */
export const guestsLabel = (guests: number) => (guests > 0 ? `+${guests} friend${guests === 1 ? '' : 's'}` : '');

/** The game page's Players value: "5 of 8". */
export const playersLabel = (m: Pick<Match, 'playersIn' | 'playersTotal'>) => `${m.playersIn} of ${m.playersTotal}`;
