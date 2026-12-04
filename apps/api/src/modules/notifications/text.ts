import type { NotificationKind } from '@circle/shared';
import { IST_OFFSET_MS } from '../../campusTime';
import type { ConversationEvent, ConversationNotificationKind, ConversationSubject, GroupNotificationKind, GroupRef } from './types';

/**
 * Every word the bell shows. A title names what happened, never who: no name, enrollment number,
 * "Anon N" or id. The body is the start of MY post or reply, or the name of the subject (listing,
 * ride, game, item).
 */

/** Kinds about a post or reply: they link to `/post/:postId`. */
export type PostNotificationKind = Exclude<NotificationKind, ConversationNotificationKind | GroupNotificationKind>;

export const POST_TITLES: Readonly<Record<PostNotificationKind, string>> = {
  reply_to_post: 'New reply on your post',
  reply_to_reply: 'New reply to your reply',
  poll_ended: 'Your poll ended',
  post_upvoted: 'Your post got an upvote',
  reply_upvoted: 'Your reply got an upvote',
};

const CONVERSATION_TITLES: Readonly<Record<Exclude<ConversationNotificationKind, 'lost_claim'>, string>> = {
  dm_message: 'New message',
  ride_request: 'Someone asked for a seat',
  ride_accepted: 'Your seat is confirmed',
  ride_declined: 'Your seat request was declined',
  ride_removed: 'You were removed from a ride',
  match_request: 'Someone wants to join your game',
  match_accepted: 'Your spot in the game is confirmed',
  match_declined: 'Your request to join was declined',
  match_removed: 'You were removed from a game',
};

export const isPostKind = (kind: NotificationKind): kind is PostNotificationKind => kind in POST_TITLES;

/** "This is mine" on a found item, or "I found it" on a lost one. */
export const LOST_CLAIM_TITLES = {
  found: 'Someone says this is theirs',
  lost: 'Someone found your item',
} as const;

export const BODY_MAX = 80;

/** The first BODY_MAX characters (whole code points), with an ellipsis if cut. */
export function bodyOf(text: string): string {
  const chars = [...text];
  return chars.length > BODY_MAX ? `${chars.slice(0, BODY_MAX).join('')}…` : text;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Campus time (IST), e.g. "Mon 2 Nov, 3:30 pm". */
export function campusWhen(at: Date): string {
  const t = new Date(at.getTime() + IST_OFFSET_MS);
  const h = t.getUTCHours();
  const minutes = String(t.getUTCMinutes()).padStart(2, '0');
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${WEEKDAYS[t.getUTCDay()]} ${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}, ${hour12}:${minutes} ${h < 12 ? 'am' : 'pm'}`;
}

/** The subject's name: what the body of a DM-linked item says. */
export function subjectLine(s: ConversationSubject): string {
  switch (s.kind) {
    case 'listing':
      return bodyOf(s.title);
    case 'ride':
      return bodyOf(`${s.destination} · ${campusWhen(s.departAt)}`);
    case 'match':
      return bodyOf(`${s.sport} · ${campusWhen(s.startsAt)}`);
    case 'lost':
      return bodyOf(s.what);
  }
}

/** The title of a DM-linked item. */
export function conversationTitle(kind: ConversationEvent['kind'], subject: ConversationSubject): string {
  if (kind === 'lost_claim') return subject.kind === 'lost' ? LOST_CLAIM_TITLES[subject.itemKind] : LOST_CLAIM_TITLES.found;
  return CONVERSATION_TITLES[kind];
}

/**
 * A message item's title, from how many messages it stands for: "New message" / "3 new messages"
 * (DMs), "New message in a group chat" / "3 new messages in a group chat" (rides and games).
 */
export function messageTitle(kind: 'dm_message' | 'group_message', count: number): string {
  const what = count > 1 ? `${count} new messages` : 'New message';
  return kind === 'group_message' ? `${what} in a group chat` : what;
}

/** "The ride you're in has a new host" / "You're now the host of a ride", and the game twins. */
export function newHostTitle(group: GroupRef['kind'], isNewHost: boolean): string {
  if (group === 'ride') return isNewHost ? "You're now the host of a ride" : "The ride you're in has a new host";
  return isNewHost ? "You're now organizing a game" : "The game you're in has a new organizer";
}
