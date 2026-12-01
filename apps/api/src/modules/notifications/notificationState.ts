/**
 * Notification lifecycle (docs/TECH.md → State machines → Notification). Owned by the
 * notifications module; only its repository's `markAllRead` changes it, and only for unread ones.
 *
 *   unread → read   (the person opens the bell: every unread one is marked read)
 *
 * Stored as `read_at` (null = unread), so the state and the time it was read are one value.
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
