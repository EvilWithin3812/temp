import { z } from 'zod';
import { enrollmentNumber } from './authors';
import { listingStatus, type Listing } from './explore';

/** How long a sold listing keeps showing (as SOLD) before it disappears for everyone. */
export const SOLD_LISTING_VISIBLE_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Whether a listing shows in Buy & Sell. The one rule both the backend and the mock use:
 * active → shown; sold → shown as SOLD until 3 days after `soldAt`; withdrawn / expired → hidden.
 */
export function isListingVisible(l: Pick<Listing, 'status' | 'soldAt'>, now: Date): boolean {
  if (l.status === 'active') return true;
  if (l.status !== 'sold' || !l.soldAt) return false;
  return now.getTime() - new Date(l.soldAt).getTime() < SOLD_LISTING_VISIBLE_MS;
}

/**
 * Buy & Sell DMs: one private conversation per (listing, buyer). Not a group chat.
 * Buyer and seller see each other's display name and enrollment number. Never the email.
 */
export const dmParticipant = z.object({
  /** The name the student chose to show ("Kabir" or "Kabir M."). */
  name: z.string().min(1).max(40),
  enrollment: enrollmentNumber,
});
export type DmParticipant = z.infer<typeof dmParticipant>;

export const conversation = z.object({
  id: z.string(),
  listing: z.object({
    id: z.string(),
    title: z.string(),
    pricePaise: z.number().int().nonnegative(),
    status: listingStatus,
  }),
  /** My side of the conversation. */
  role: z.enum(['buyer', 'seller']),
  other: dmParticipant,
  lastMessage: z.object({ text: z.string(), sentAt: z.string(), mine: z.boolean() }).nullable(),
  unread: z.number().int().nonnegative(),
  updatedAt: z.string(),
});
export type Conversation = z.infer<typeof conversation>;

export const DM_MAX_LENGTH = 1000;

export const dmMessage = z.object({
  id: z.string(),
  conversationId: z.string(),
  mine: z.boolean(),
  text: z.string().max(DM_MAX_LENGTH),
  sentAt: z.string(),
});
export type DmMessage = z.infer<typeof dmMessage>;

export const sendDmInput = z.object({ text: z.string().trim().min(1).max(DM_MAX_LENGTH) });
export type SendDmInput = z.infer<typeof sendDmInput>;
