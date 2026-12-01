import { z } from 'zod';

/** What a bell notification is about (docs/PRODUCT.md → Community feed → Notifications). */
export const NOTIFICATION_KINDS = ['reply_to_post', 'reply_to_reply', 'poll_ended'] as const;
export const notificationKind = z.enum(NOTIFICATION_KINDS);
export type NotificationKind = z.infer<typeof notificationKind>;

/**
 * One bell item. It never says who replied: the title names the kind ("New reply on your post"),
 * the body quotes the start of MY post, and `href` opens the thread. Lifecycle `unread → read`.
 */
export const notification = z.object({
  id: z.string(),
  kind: notificationKind,
  title: z.string(),
  body: z.string(),
  href: z.string(),
  createdAt: z.string(),
  read: z.boolean(),
});
export type Notification = z.infer<typeof notification>;

/** How many bell items the list returns (newest first). */
export const NOTIFICATIONS_MAX = 50;
