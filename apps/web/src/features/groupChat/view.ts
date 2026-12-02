import type { RideChatMessage, RideMember } from '@circle/shared';

/**
 * Words shared by every group chat (a ride's and a game's: same line kinds, same member shape).
 * First names only: an event names the person it's about ("Asha joined"), or says "You" when it's
 * me. `leader` is what the chat calls the person in charge: the ride's "host", the game's "organizer".
 */
export type GroupLeader = 'host' | 'organizer';

/** One line of a group chat: a message, or an event (joined, left, was removed, is now the leader). */
export type GroupChatLine = Pick<RideChatMessage, 'id' | 'kind' | 'from' | 'mine' | 'text' | 'sentAt'>;

/** A group chat member (ride and game members have the same shape). */
export type GroupMember = RideMember;

/** "Asha joined", "Rahul left", "Karan was removed", "Asha is now the host"; "You joined", "You are now the organizer". */
export function groupEventText(m: Pick<GroupChatLine, 'kind' | 'from' | 'mine' | 'text'>, leader: GroupLeader): string {
  const who = m.mine ? 'You' : m.from;
  switch (m.kind) {
    case 'joined':
      return `${who} joined`;
    case 'left':
      return `${who} left`;
    case 'removed':
      return `${who} ${m.mine ? 'were' : 'was'} removed`;
    case 'host':
      return `${who} ${m.mine ? 'are' : 'is'} now the ${leader}`;
    case 'text':
      return m.text ?? '';
  }
}

export const isEvent = (m: Pick<GroupChatLine, 'kind'>) => m.kind !== 'text';

/** The list row's last line: "Asha: on my way", "You: sure", or the event ("Dev joined"). */
export function groupChatPreview(lastMessage: Pick<GroupChatLine, 'kind' | 'from' | 'mine' | 'text'> | null, leader: GroupLeader): string {
  if (!lastMessage) return 'No messages yet';
  if (isEvent(lastMessage)) return groupEventText(lastMessage, leader);
  return `${lastMessage.mine ? 'You' : lastMessage.from}: ${lastMessage.text ?? ''}`;
}

/** "Host", "You", "Organizer · You" under a member's name. */
export const memberMeta = (m: Pick<GroupMember, 'isOrganizer' | 'isMe'>, leader: GroupLeader) =>
  [m.isOrganizer && (leader === 'host' ? 'Host' : 'Organizer'), m.isMe && 'You'].filter(Boolean).join(' · ');
