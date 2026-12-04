import type { Conversation } from '@circle/shared';
import { rupees } from '../../lib/format';
import { matchTime } from '../explore/matchView';
import { isRideFull } from '../explore/rideView';
import { lostSubjectLine } from '../lostfound/view';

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
  rider: 'Rider',
  replier: 'Replying',
  poster: 'Your post',
};

/**
 * My side of the conversation, shown on the DM's subject strip. A ride's owner is an `organizer`
 * too, but "Your ride" says it better.
 */
export const roleLabel = (role: Conversation['role'], kind?: Conversation['subject']['kind']) =>
  kind === 'ride' && role === 'organizer' ? 'Your ride' : ROLE_LABELS[role];

/** "Study lamp · ₹350", "Badminton · Today 7:00 PM" or "IGI Airport, T3 · Tue 1 Dec 5:30 AM". */
export function subjectLine(subject: Conversation['subject'], now?: Date): string {
  switch (subject.kind) {
    case 'listing':
      return `${subject.title} · ${rupees(subject.pricePaise)}`;
    case 'match':
      return `${subject.sport} · ${matchTime(subject.startsAt, now)}`;
    case 'ride':
      return `${subject.destination} · ${matchTime(subject.departAt, now)}`;
    case 'lost':
      return lostSubjectLine(subject);
  }
}

/** The hint in an empty DM. The one who started it (buyer / player / rider) is nudged to say hi. */
export function dmIntro(c: Pick<Conversation, 'role' | 'other' | 'subject'>, now?: Date): string {
  const name = c.other.name;
  if (c.role === 'seller' || c.role === 'organizer' || c.role === 'poster') return `${name} hasn't written yet.`;
  switch (c.subject.kind) {
    case 'listing':
      return `Say hi to ${name} and ask about the ${c.subject.title.toLowerCase()}.`;
    case 'match':
      return `Say hi to ${name} about ${c.subject.sport} on ${matchTime(c.subject.startsAt, now)}.`;
    case 'ride':
      return `Say hi to ${name} about the ride to ${c.subject.destination} on ${matchTime(c.subject.departAt, now)}.`;
    case 'lost': {
      const who = c.other.anonymous ? 'the poster' : name;
      const what = c.subject.what.toLowerCase();
      return c.subject.itemKind === 'found'
        ? `Tell ${who} why the ${what} is yours, and where to meet.`
        : `Tell ${who} where you found the ${what}.`;
    }
  }
}

/**
 * Why the composer is gone when `canReply` is false (ride DMs: once the ride isn't open and the
 * rider wasn't accepted, or once the DM's host has left the ride; match DMs: once the DM's
 * organizer has handed the game over). Same words for both sides.
 * `null` = I can write.
 */
export function readOnlyNotice(c: Pick<Conversation, 'canReply' | 'subject'>): string | null {
  if (c.canReply) return null;
  if (c.subject.kind === 'match') return 'This game has a new organizer. This chat is read-only now.';
  if (c.subject.kind === 'ride') {
    if (c.subject.status === 'cancelled') return 'This ride was cancelled. You can no longer message here.';
    // Still writable by the ride's rules, so the host must have changed (or this is the old host's side).
    const request = c.subject.request;
    if (c.subject.status === 'open' || request?.status === 'accepted' || request?.status === 'promoted' || request?.declinedBecauseHostLeft) {
      return 'The host left this ride, so this chat is read-only.';
    }
    if (!isRideFull(c.subject)) return 'This ride is closed. Only riders in it can message.';
  }
  return 'This ride is full. Only riders in it can message.';
}
