import type { NotificationKind } from '@circle/shared';

/**
 * A bell notification as stored: who gets it (an author id, never sent), what kind, and the post
 * (and, for replies, the reply) it is about. Never the reply's text or who replied.
 */
export interface NotificationRecord {
  id: string;
  recipientAuthorId: string;
  kind: NotificationKind;
  postId: string;
  /** The new reply, for reply kinds; null for `poll_ended`. */
  replyId: string | null;
  createdAt: Date;
  /** Null while unread (notificationState.ts). */
  readAt: Date | null;
}

export type NewNotification = Omit<NotificationRecord, 'id' | 'readAt'>;

// Ports. Notifications imports no other content module: the feed's `PostLookup` and the polls
// service satisfy these, and threads sends through `NotificationSender` (wired in container.ts).

/** What the bell may know about posts: published ones only. */
export interface NotificationPosts {
  /** Ids of the author's published posts (to find their ended polls). */
  publishedIdsBy(authorId: string): Promise<string[]>;
  /** Text of the published ones among `postIds` (removed posts are absent). */
  publishedTexts(postIds: readonly string[]): Promise<Map<string, string>>;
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

/** How other modules send bell notifications. Never throws: a failed send must not fail the action. */
export interface NotificationSender {
  replyCreated(event: ReplyEvent): Promise<void>;
}
