import type { Match } from '@circle/shared';
import { clock, dayLabel } from '../../lib/format';

/**
 * What a student can do with a match, derived from the Match state machine
 * (recruiting ⇄ full → played; → cancelled; owned by the sports module).
 */
export type MatchAction = 'join' | 'open_chat' | 'full' | 'played' | 'cancelled';

export function matchAction(m: Pick<Match, 'status' | 'joinedByMe'>): MatchAction {
  if (m.status === 'cancelled') return 'cancelled';
  if (m.joinedByMe) return 'open_chat';
  switch (m.status) {
    case 'recruiting':
      return 'join';
    case 'full':
      return 'full';
    case 'played':
      return 'played';
  }
}

export const playersStillNeeded = (m: Pick<Match, 'playersTotal' | 'members'>) => Math.max(0, m.playersTotal - m.members.length);

/** "Need 2", or "Full". */
export function needLabel(m: Pick<Match, 'playersTotal' | 'members'>): string {
  const need = playersStillNeeded(m);
  return need > 0 ? `Need ${need}` : 'Full';
}

/** "Today 7:00 PM", "Tomorrow 6:30 AM", "Sat 5 Dec 4:00 PM". */
export const matchTime = (iso: string, now: Date) => `${dayLabel(iso, now)} ${clock(iso)}`;
