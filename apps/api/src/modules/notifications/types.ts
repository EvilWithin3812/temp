import type { LostItem, NotificationKind, SPORTS } from '@circle/shared';

/**
 * A bell notification as stored: who gets it (an author id, never sent), what kind, and what it is
 * about. Never who did it (no replier, voter or sender), and never the reply's or message's text.
 * - About a post (`POST_KINDS`): `postId` (and `replyId` for reply kinds: the new reply; for
 *   `reply_upvoted`: my upvoted reply). The text is built from MY post or reply when listed.
 * - About a DM (`CONVERSATION_KINDS`): `conversationId`, plus `title` and `body` written when it
 *   was created (the body names the subject: listing, ride, game or item).
 */
export interface NotificationRecord {
  id: string;
  recipientAuthorId: string;
  kind: NotificationKind;
  postId: string | null;
  replyId: string | null;
  conversationId: string | null;
  title: string | null;
  body: string | null;
  createdAt: Date;
  /** Null while unread (notificationState.ts). */
  readAt: Date | null;
}

export type NewNotification = Omit<NotificationRecord, 'id' | 'readAt'>;

/** Kinds about a DM: they link to `/messages/:conversationId`. */
export type ConversationNotificationKind = Extract<
  NotificationKind,
  'dm_message' | 'ride_request' | 'ride_accepted' | 'ride_declined' | 'ride_removed' | 'match_request' | 'match_accepted' | 'match_declined' | 'match_removed' | 'lost_claim'
>;

// Ports. Notifications imports no other content module: the feed's `PostLookup`, threads'
// `ReplyLookup` and the polls service satisfy these, and the other modules send through
// `NotificationSender` (wired in container.ts).

/** What the bell may know about posts: published ones only. */
export interface NotificationPosts {
  /** Ids of the author's published posts (to find their ended polls). */
  publishedIdsBy(authorId: string): Promise<string[]>;
  /** Text of the published ones among `postIds` (removed posts are absent). */
  publishedTexts(postIds: readonly string[]): Promise<Map<string, string>>;
}

/** What the bell may know about replies (for `reply_upvoted`): published ones only. */
export interface NotificationReplies {
  /** Text of the published ones among `replyIds` (deleted replies are absent). */
  publishedTexts(replyIds: readonly string[]): Promise<Map<string, string>>;
}

/** Polls that have closed (polls' service satisfies it). */
export interface EndedPolls {
  /** Post id → `ends_at`, for those of `postIds` whose poll has closed. */
  endedAmong(postIds: readonly string[]): Promise<Map<string, Date>>;
}

/** A new reply, as threads reports it: only author ids, which never leave the server. */
export interface ReplyEvent {
  postId: string;
  replyId: string;
  replierAuthorId: string;
  postAuthorId: string;
  /** The author of the reply it answers; null when it answers the post. */
  replyToAuthorId: string | null;
}

/** An upvote that was actually turned on (not a repeat). The voter is only used to skip my own. */
export type UpvoteEvent =
  | { target: 'post'; postId: string; authorId: string; voterAuthorId: string }
  | { target: 'reply'; postId: string; replyId: string; authorId: string; voterAuthorId: string };

/** What a DM-linked item is about, as the sending module knows it. The body names it; never a person. */
export type ListingSubject = { kind: 'listing'; title: string };
export type RideSubject = { kind: 'ride'; destination: string; departAt: Date };
export type MatchSubject = { kind: 'match'; sport: (typeof SPORTS)[number]; startsAt: Date };
export type LostSubject = { kind: 'lost'; itemKind: LostItem['kind']; what: string };
export type ConversationSubject = ListingSubject | RideSubject | MatchSubject | LostSubject;

/** The DM an item links to and what it is about. */
export interface About<S extends ConversationSubject> {
  conversationId: string;
  subject: S;
}

/**
 * Something that happened in or around a DM. `about` is read only when the item will really be
 * created (not my own action, and the recipient's switch is on); a failure there never reaches the
 * caller, and null creates nothing (e.g. no DM to link to).
 */
export type ConversationEvent = {
  recipientAuthorId: string;
  /** Who did it: nobody is notified about their own action. Never stored. */
  actorAuthorId: string;
} & (
  | { kind: 'dm_message'; about: () => Promise<About<ConversationSubject> | null> }
  | { kind: 'ride_request' | 'ride_accepted' | 'ride_declined' | 'ride_removed'; about: () => Promise<About<RideSubject> | null> }
  | { kind: 'match_request' | 'match_accepted' | 'match_declined' | 'match_removed'; about: () => Promise<About<MatchSubject> | null> }
  | { kind: 'lost_claim'; about: () => Promise<About<LostSubject> | null> }
);

/**
 * How other modules send bell notifications, after their action has committed. Never throws: a
 * failed send must not fail the action. Never notifies anyone about their own action, and creates
 * nothing when the recipient switched that group off.
 */
export interface NotificationSender {
  replyCreated(event: ReplyEvent): Promise<void>;
  upvoted(event: UpvoteEvent): Promise<void>;
  conversationEvent(event: ConversationEvent): Promise<void>;
}

