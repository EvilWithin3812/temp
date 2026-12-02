/**
 * Notification lifecycle (docs/TECH.md → State machines → Notification). Owned by the
 * notifications module; only its repository's `markAllRead` changes it, and only for unread ones.
 *
 *   unread → read   (the person opens the bell: every unread one is marked read)
 *
 * Stored as `read_at` (null = unread), so the state and the time it was read are one value.
 * Expiry is not a state: every item, read or not, is deleted NOTIFICATION_TTL_DAYS after it was
 * created (see the service), and the list never shows older ones.
 */
export type NotificationStatus = 'unread' | 'read';

export const NOTIFICATION_TRANSITIONS: Readonly<Record<NotificationStatus, readonly NotificationStatus[]>> = {
  unread: ['read'],
  read: [],
};

export function canTransitionNotification(from: NotificationStatus, to: NotificationStatus): boolean {
  return NOTIFICATION_TRANSITIONS[from].includes(to);
}

export function notificationStatus(readAt: Date | null): NotificationStatus {
  return readAt === null ? 'unread' : 'read';
}
