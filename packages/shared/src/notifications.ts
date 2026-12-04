import { z } from 'zod';

/** What a bell notification is about (docs/PRODUCT.md → Notifications). */
export const NOTIFICATION_KINDS = [
  'reply_to_post',
  'reply_to_reply',
  'poll_ended',
  'post_upvoted',
  'reply_upvoted',
  'dm_message',
  'ride_request',
  'ride_accepted',
  'ride_declined',
  'ride_removed',
  'match_request',
  'match_accepted',
  'match_declined',
  'match_removed',
  'lost_claim',
  'group_message',
  'ride_new_host',
  'match_new_host',
] as const;
export const notificationKind = z.enum(NOTIFICATION_KINDS);
export type NotificationKind = z.infer<typeof notificationKind>;

/**
 * One bell item. It never says who did it (no name, enrollment or "Anon N"): the title names the
 * kind ("Your post got an upvote", "Someone asked for a seat"), the body quotes the start of MY
 * post or names MY subject (the ride, game, listing or item), and `href` opens it.
 * Lifecycle `unread → read`; every item is deleted 7 days after it was created.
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

/** Bell items are deleted this many days after they're created. */
export const NOTIFICATION_TTL_DAYS = 7;

/** The on/off switches on You → Notifications, and which kinds each one covers. */
export const NOTIFICATION_GROUPS = {
  replies: ['reply_to_post', 'reply_to_reply'],
  upvotes: ['post_upvoted', 'reply_upvoted'],
  polls: ['poll_ended'],
  messages: ['dm_message', 'group_message'],
  plans: ['ride_request', 'ride_accepted', 'ride_declined', 'ride_removed', 'match_request', 'match_accepted', 'match_declined', 'match_removed', 'ride_new_host', 'match_new_host'],
  lostFound: ['lost_claim'],
} as const satisfies Record<string, readonly NotificationKind[]>;
export type NotificationGroup = keyof typeof NOTIFICATION_GROUPS;

/** GET/PUT /api/me/notification-settings. Everything on by default; a switched-off kind is never created. */
export const notificationSettings = z.object({
  replies: z.boolean(),
  upvotes: z.boolean(),
  polls: z.boolean(),
  messages: z.boolean(),
  plans: z.boolean(),
  lostFound: z.boolean(),
});
export type NotificationSettings = z.infer<typeof notificationSettings>;
export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  replies: true, upvotes: true, polls: true, messages: true, plans: true, lostFound: true,
};
/** PUT body: any subset of the switches. */
export const notificationSettingsPatch = notificationSettings.partial();
