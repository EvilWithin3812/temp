import { z } from 'zod';
import { enrollmentNumber } from './authors';
import { listingStatus, lostItemStatus, matchStatus, rideStatus, SPORTS } from './explore';
import { joinRequest } from './sports';

/**
 * DMs: private one-to-one conversations (a ride's group chat is separate: `rideChat.ts`). Each is about one subject:
 * - a Buy & Sell listing: one per (listing, buyer). Both sides see name + enrollment number.
 * - a Sports match: one per (match, player). Both sides see the first name only.
 * - a Ride: one per (ride, rider, host): asking the new host after a host change opens a new one. First name only. Once the ride isn't open, only accepted riders
 *   (and the owner, with them) can still write; other DMs about it become read-only (`canReply`).
 * - a Lost & Found item: one per (item, person who replies). The replier sees the poster as
 *   "Anonymous" (anonymous posts) or the first name; the poster sees the replier's first name only.
 * Never an email. The conversation's `starter` is the buyer / player, the `owner` the seller / organizer.
 */
export const dmParticipant = z.object({
  /** First name only, or "Anonymous" when `anonymous` is set. */
  name: z.string().min(1).max(40),
  /** Buy & Sell DMs only. */
  enrollment: enrollmentNumber.optional(),
  /** The poster of an anonymous Lost & Found item: nothing about them is shown. */
  anonymous: z.literal(true).optional(),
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
  z.object({
    kind: z.literal('ride'),
    id: z.string(),
    direction: z.enum(['leaving', 'returning']),
    destination: z.string(),
    departAt: z.string(),
    seatsTotal: z.number().int(),
    /** Owner + accepted riders. */
    seatsTaken: z.number().int(),
    status: rideStatus,
    /** The rider's seat request in this conversation, if they've asked. */
    request: joinRequest.nullable(),
  }),
  z.object({
    kind: z.literal('lost'),
    id: z.string(),
    itemKind: z.enum(['lost', 'found']),
    what: z.string(),
    /** The item's photo (`/media/<id>.jpg`), or null. */
    photoUrl: z.string().min(1).nullable(),
    status: lostItemStatus,
  }),
]);
export type DmSubject = z.infer<typeof dmSubject>;

export const conversation = z.object({
  id: z.string(),
  subject: dmSubject,
  /**
   * My side: buyer / seller (listings), player / organizer (matches), rider / organizer (rides),
   * replier / poster (Lost & Found).
   */
  role: z.enum(['buyer', 'seller', 'player', 'organizer', 'rider', 'replier', 'poster']),
  other: dmParticipant,
  lastMessage: z.object({ text: z.string(), sentAt: z.string(), mine: z.boolean() }).nullable(),
  unread: z.number().int().nonnegative(),
  updatedAt: z.string(),
  /** Whether I can send here. False only for ride DMs once the ride isn't open and the rider wasn't accepted. */
  canReply: z.boolean(),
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

/**
 * Chats erase themselves for both people once their subject is over (docs/TECH.md decision 45):
 * rides and games 24 hours after they leave / start (or are cancelled); Buy & Sell listings and
 * Lost & Found items 3 days after they're sold / resolved (or expire). Until then anyone can
 * screenshot or report what they need.
 */
export const CHAT_KEEP_AFTER_PLAN_MS = 24 * 60 * 60 * 1000;
export const CHAT_KEEP_AFTER_ITEM_MS = 3 * 24 * 60 * 60 * 1000;
