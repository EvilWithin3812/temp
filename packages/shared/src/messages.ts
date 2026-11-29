import { z } from 'zod';
import { enrollmentNumber } from './authors';
import { listingStatus, matchStatus, SPORTS } from './explore';
import { joinRequest } from './sports';

/**
 * DMs: private one-to-one conversations, never group chats. Each is about one subject:
 * - a Buy & Sell listing: one per (listing, buyer). Both sides see name + enrollment number.
 * - a Sports match: one per (match, player). Both sides see the display name only.
 * Never an email. The conversation's `starter` is the buyer / player, the `owner` the seller / organizer.
 */
export const dmParticipant = z.object({
  /** The name the student chose to show ("Kabir" or "Kabir M."). */
  name: z.string().min(1).max(40),
  /** Only in Buy & Sell DMs. */
  enrollment: enrollmentNumber.optional(),
});
export type DmParticipant = z.infer<typeof dmParticipant>;

export const dmSubject = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('listing'),
    id: z.string(),
    title: z.string(),
    pricePaise: z.number().int().nonnegative(),
    status: listingStatus,
  }),
  z.object({
    kind: z.literal('match'),
    id: z.string(),
    sport: z.enum(SPORTS),
    startsAt: z.string(),
    playersTotal: z.number().int(),
    playersIn: z.number().int(),
    status: matchStatus,
    /** The player's join request in this conversation, if they've asked. */
    request: joinRequest.nullable(),
  }),
]);
export type DmSubject = z.infer<typeof dmSubject>;

export const conversation = z.object({
  id: z.string(),
  subject: dmSubject,
  /** My side: buyer / seller for listings, player / organizer for matches. */
  role: z.enum(['buyer', 'seller', 'player', 'organizer']),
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
