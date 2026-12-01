import type { NewNotification, NotificationRecord } from './types';

export interface NotificationsRepository {
  insert(n: NewNotification): Promise<void>;
  /** One `poll_ended` per (recipient, post), created at the poll's end; ones that exist are skipped. */
  insertPollEnded(recipientAuthorId: string, ended: ReadonlyArray<{ postId: string; endedAt: Date }>): Promise<void>;
  /** The recipient's notifications, newest first (ties on id), at most `limit`. */
  listFor(recipientAuthorId: string, limit: number): Promise<NotificationRecord[]>;
  /** `unread → read` for every unread one of the recipient (read ones keep their read_at). */
  markAllRead(recipientAuthorId: string, at: Date): Promise<void>;
}
