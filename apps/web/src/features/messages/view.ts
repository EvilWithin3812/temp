import type { Conversation } from '@circle/shared';
import { rupees } from '../../lib/format';
import { matchTime } from '../explore/matchView';

/** "You: …" for my last message, the text for theirs, a hint when nobody has written yet. */
export function previewOf(c: Pick<Conversation, 'lastMessage'>): string {
  if (!c.lastMessage) return 'No messages yet';
  return c.lastMessage.mine ? `You: ${c.lastMessage.text}` : c.lastMessage.text;
}

const ROLE_LABELS: Record<Conversation['role'], string> = {
  seller: 'Selling',
  buyer: 'Buying',
  organizer: 'Organizing',
  player: 'Playing',
};

/** My side of the conversation, shown on the DM's subject strip. */
export const roleLabel = (role: Conversation['role']) => ROLE_LABELS[role];

/** "Study lamp · ₹350" or "Badminton · Today 7:00 PM". */
export function subjectLine(subject: Conversation['subject'], now?: Date): string {
  return subject.kind === 'listing'
    ? `${subject.title} · ${rupees(subject.pricePaise)}`
    : `${subject.sport} · ${matchTime(subject.startsAt, now)}`;
}

/** The hint in an empty DM. The one who started it (buyer / player) is nudged to say hi. */
export function dmIntro(c: Pick<Conversation, 'role' | 'other' | 'subject'>, now?: Date): string {
  const name = c.other.name;
  if (c.role === 'seller' || c.role === 'organizer') return `${name} hasn't written yet.`;
  return c.subject.kind === 'listing'
    ? `Say hi to ${name} and ask about the ${c.subject.title.toLowerCase()}.`
    : `Say hi to ${name} about ${c.subject.sport} on ${matchTime(c.subject.startsAt, now)}.`;
}
