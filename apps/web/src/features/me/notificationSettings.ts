import type { NotificationGroup } from '@circle/shared';

/** The You → Notifications switches, in order. Each covers the kinds in `NOTIFICATION_GROUPS[key]`. */
export const NOTIFICATION_SWITCHES: Array<{ key: NotificationGroup; label: string }> = [
  { key: 'replies', label: 'Replies' },
  { key: 'upvotes', label: 'Upvotes' },
  { key: 'polls', label: 'Polls' },
  { key: 'messages', label: 'Messages and group chats' },
  { key: 'plans', label: 'Rides & sports' },
  { key: 'lostFound', label: 'Lost & Found' },
];
