import type { NotificationSettings } from '@circle/shared';
import type { GroupChatRef, NewNotification, NotificationRecord } from './types';

export interface NotificationsRepository {
  insert(n: NewNotification): Promise<void>;
  /**
   * A message item (`dm_message`, `group_message`): the recipient's unread one for that chat gets
   * one more message and moves to `createdAt`; with none, a new one (count 1). Atomic: two racing
   * messages never make two items.
   */
  upsertMessage(n: NewNotification): Promise<void>;
  /** One `poll_ended` per (recipient, post), created at the poll's end; ones that exist are skipped. */
  insertPollEnded(recipientAuthorId: string, ended: ReadonlyArray<{ postId: string; endedAt: Date }>): Promise<void>;
  /** The recipient's notifications created after `since`, newest first (ties on id), at most `limit`. */
  listFor(recipientAuthorId: string, since: Date, limit: number): Promise<NotificationRecord[]>;
  /** `unread → read` for every unread one of the recipient (read ones keep their read_at). */
  markAllRead(recipientAuthorId: string, at: Date): Promise<void>;
  /** `unread → read` for the recipient's unread items about one DM. */
  markConversationRead(recipientAuthorId: string, conversationId: string, at: Date): Promise<void>;
  /** Deletes the recipient's notifications created at or before `cutoff`. */
  deleteExpiredFor(recipientAuthorId: string, cutoff: Date): Promise<void>;
  /** Deletes every item about these DMs (their chats are being erased, decision 45). */
  deleteAboutConversations(conversationIds: readonly string[]): Promise<void>;
  /** Deletes one person's items about one ride or game group chat (they left it or were removed). */
  deleteGroupChatItemsFor(recipientAuthorId: string, group: GroupChatRef): Promise<void>;
  /** Deletes every item about these ride and game group chats (being erased, decision 45). */
  deleteAboutGroupChats(rideIds: readonly string[], matchIds: readonly string[]): Promise<void>;
  /** Deletes everyone's notifications created at or before `cutoff` (the hourly sweep). */
  deleteExpired(cutoff: Date): Promise<void>;

  /** The switches the person changed (any subset, unvalidated); null if they never changed one. */
  findSettings(authorId: string): Promise<Partial<Record<keyof NotificationSettings, unknown>> | null>;
  /** Merges `patch` into the person's stored switches (one atomic upsert). */
  mergeSettings(authorId: string, patch: Partial<NotificationSettings>, at: Date): Promise<void>;
}
