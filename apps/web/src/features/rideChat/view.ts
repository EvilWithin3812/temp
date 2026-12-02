import type { RideChat, RideChatMessage } from '@circle/shared';
import { matchTime } from '../explore/matchView';

/**
 * Words for a ride's group chat. First names only: an event names the person it's about ("Asha
 * joined"), or says "You" when it's me.
 */

/** "Asha joined", "Rahul left", "Karan was removed", "Asha is now the host"; "You joined", "You are now the host". */
export function eventText(m: Pick<RideChatMessage, 'kind' | 'from' | 'mine' | 'text'>): string {
  const who = m.mine ? 'You' : m.from;
  switch (m.kind) {
    case 'joined':
      return `${who} joined`;
    case 'left':
      return `${who} left`;
    case 'removed':
      return `${who} ${m.mine ? 'were' : 'was'} removed`;
    case 'host':
      return `${who} ${m.mine ? 'are' : 'is'} now the host`;
    case 'text':
      return m.text ?? '';
  }
}

export const isEvent = (m: Pick<RideChatMessage, 'kind'>) => m.kind !== 'text';

/** The list row's last line: "Asha: on my way", "You: sure", or the event ("Dev joined"). */
export function chatPreview(c: Pick<RideChat, 'lastMessage'>): string {
  const m = c.lastMessage;
  if (!m) return 'No messages yet';
  if (isEvent(m)) return eventText(m);
  return `${m.mine ? 'You' : m.from}: ${m.text ?? ''}`;
}

/** Header subtitle: "Sat 5 Dec 10:00 AM · Kabir, Aarav, Dev" (me included, by first name). */
export function chatSubtitle(c: Pick<RideChat, 'ride' | 'members'>, now?: Date): string {
  return `${matchTime(c.ride.departAt, now)} · ${c.members.map((m) => m.name).join(', ')}`;
}

/** The hint in a chat with no lines yet (only the host can be in it alone). */
export function emptyChatText(c: Pick<RideChat, 'members'>): string {
  if (c.members.length <= 1) return 'No one has joined yet. Riders you accept join this chat.';
  return 'Say hi to everyone in this ride.';
}

/** Why the composer is off (`canSend` false): the ride has left or is over. `null` = I can write. */
export function chatReadOnlyNotice(c: Pick<RideChat, 'canSend'>): string | null {
  return c.canSend ? null : 'This ride has left. The chat is read-only now.';
}
