import { z } from 'zod';

export const planKind = z.enum(['ride', 'match']);
export const plan = z.object({
  id: z.string(),
  kind: planKind,
  /** The ride or match this plan belongs to. */
  refId: z.string(),
  title: z.string(),
  subtitle: z.string(),
  startsAt: z.string(),
  unread: z.number().int().nonnegative(),
  muted: z.boolean(),
  isOrganizer: z.boolean(),
  chat: z.enum(['active', 'archived']),
});
export type Plan = z.infer<typeof plan>;

export const chatMessage = z.object({
  id: z.string(),
  planId: z.string(),
  /** First name only (or "You"). */
  from: z.string(),
  mine: z.boolean(),
  text: z.string().max(1000),
  sentAt: z.string(),
});
export type ChatMessage = z.infer<typeof chatMessage>;

export const notification = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  href: z.string(),
  read: z.boolean(),
});
export type Notification = z.infer<typeof notification>;
