import type { MatchChat, MatchChatMessage } from '@circle/shared';
import { matchTime } from '../explore/matchView';
import { groupChatPreview, groupEventText } from '../groupChat/view';

/**
 * Words for a game's group chat (the shared words live in `groupChat/view`). First names only: an
 * event names the person it's about ("Riya joined"), or says "You" when it's me.
 */

/** "Riya joined", "Kabir left", "Meera was removed", "Riya is now the organizer"; "You are now the organizer". */
export const eventText = (m: Pick<MatchChatMessage, 'kind' | 'from' | 'mine' | 'text'>): string => groupEventText(m, 'organizer');

/** The list row's last line: "Dev: bring a bat", "You: sure", or the event ("Dev joined"). */
export const chatPreview = (c: Pick<MatchChat, 'lastMessage'>): string => groupChatPreview(c.lastMessage, 'organizer');

/** Header subtitle: "Sat 5 Dec 4:00 PM · Kabir, Dev" (me included, by first name). */
export function chatSubtitle(c: Pick<MatchChat, 'match' | 'members'>, now?: Date): string {
  return `${matchTime(c.match.startsAt, now)} · ${c.members.map((m) => m.name).join(', ')}`;
}

/** The hint in a chat with no lines yet (only the organizer can be in it alone). */
export function emptyChatText(c: Pick<MatchChat, 'members'>): string {
  if (c.members.length <= 1) return 'No one has joined yet. Players you accept join this chat.';
  return 'Say hi to everyone in this game.';
}

/** Why the composer is off (`canSend` false): the game is over. `null` = I can write. */
export function chatReadOnlyNotice(c: Pick<MatchChat, 'canSend'>): string | null {
  return c.canSend ? null : 'This game is over. The chat is read-only now.';
}
