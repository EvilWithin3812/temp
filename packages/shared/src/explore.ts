import { z } from 'zod';
import { enrollmentNumber, publicAuthor } from './authors';

/**
 * My side of a join request (ride seat or match spot). `none` = never asked (or withdrew / left).
 * `removed`: the ride's host (or the game's organizer) removed me; I can't ask to join that ride
 * or game again.
 */
export const myJoinRequest = z.enum(['none', 'requested', 'accepted', 'declined', 'removed']);
export type MyJoinRequest = z.infer<typeof myJoinRequest>;

/**
 * Ride: open ⇄ full, open/full ⇄ closed, → cancelled, → completed. Owned by the rides module.
 * Riders ask for a seat in a private DM with the host (the owner): an accepted request takes a seat
 * and joins the ride's group chat (`rideChat.ts`); the last seat makes it `full`, which
 * auto-declines waiting requests and stops new contact. The host can remove a rider (frees the
 * seat). If the host leaves, the rider accepted first becomes the host; if nobody is left, the ride
 * is `cancelled` (hidden everywhere).
 */
export const rideStatus = z.enum(['open', 'full', 'closed', 'cancelled', 'completed']);
export type RideStatus = z.infer<typeof rideStatus>;

/** A person in a ride, by first name only. Never an enrollment number or email. */
export const rideMember = z.object({
  name: z.string().min(1).max(40),
  /** The host (the ride's current owner). */
  isOrganizer: z.boolean(),
  /** This member is me. */
  isMe: z.boolean(),
  /**
   * The rider's seat request id, for "Remove" (`POST /api/rides/requests/:id/remove`). Only sent to
   * the host, and only on riders (never on the host's own entry).
   */
  requestId: z.string().optional(),
});
export type RideMember = z.infer<typeof rideMember>;

export const ride = z.object({
  id: z.string(),
  direction: z.enum(['leaving', 'returning']),
  destination: z.string(),
  /** ISO start of the departure window; `windowEnd` is set for a 30-min window. */
  departAt: z.string(),
  windowEnd: z.string().optional(),
  /** Counts the owner: a 4-seat ride with the owner and one rider has 2 seats left. */
  seatsTotal: z.number().int().min(1).max(6),
  /**
   * Who's going: the host first, then accepted riders in the order they were accepted. First names
   * only. `members[1]` is who becomes the host if the host leaves.
   */
  members: z.array(rideMember),
  note: z.string().max(200).optional(),
  meetPoint: z.string().optional(),
  status: rideStatus,
  isMine: z.boolean(),
  /** My seat request (always `none` on my own ride). Withdrawn or left shows as `none`. */
  myRequest: myJoinRequest,
  /** My DM with the current host about this ride, if one exists (never set on my own ride). */
  conversationId: z.string().nullable(),
  /** I'm the host or an accepted rider, so I can open the ride's group chat (`/rides/:id/chat`). */
  inGroupChat: z.boolean(),
});
export type Ride = z.infer<typeof ride>;

export const createRideInput = z.object({
  direction: z.enum(['leaving', 'returning']),
  destination: z.string().trim().min(1).max(60),
  departAt: z.string(),
  windowEnd: z.string().optional(),
  seatsTotal: z.number().int().min(1).max(6),
  note: z.string().trim().max(200).optional(),
});
export type CreateRideInput = z.infer<typeof createRideInput>;

/** Listing: active → sold / withdrawn / expired; expired → active. Never anonymous. */
export const listingStatus = z.enum(['active', 'sold', 'withdrawn', 'expired']);
export const LISTING_CATEGORIES = ['Books', 'Electronics', 'Hostel', 'Cycles', 'Clothing', 'Other'] as const;
export const LISTING_CONDITIONS = ['New', 'Like new', 'Good', 'Used'] as const;
export const LISTING_MAX_PHOTOS = 5;

export const listing = z.object({
  id: z.string(),
  title: z.string().max(80),
  pricePaise: z.number().int().nonnegative(),
  category: z.enum(LISTING_CATEGORIES),
  condition: z.enum(LISTING_CONDITIONS),
  details: z.string().max(500).optional(),
  photoLabels: z.array(z.string()).max(LISTING_MAX_PHOTOS),
  /** Real photos (served under `/media/…`), in order. Empty until the seller adds some. */
  photoUrls: z.array(z.string().min(1)).max(LISTING_MAX_PHOTOS).default([]),
  seller: enrollmentNumber,
  status: listingStatus,
  createdAt: z.string(),
  /** Set when the seller marks it sold. The listing then shows SOLD for 3 days, then disappears. */
  soldAt: z.string().optional(),
  isMine: z.boolean(),
});
export type Listing = z.infer<typeof listing>;

export const createListingInput = listing
  .pick({ title: true, pricePaise: true, category: true, condition: true, details: true, photoLabels: true })
  .extend({
    title: z.string().trim().min(1).max(80),
    /** Ready photo uploads (`./media`), in order. */
    photoIds: z.array(z.uuid()).max(LISTING_MAX_PHOTOS).optional(),
  });
export type CreateListingInput = z.infer<typeof createListingInput>;

export const SPORTS = [
  'Badminton', 'Football', 'Cricket', 'Basketball', 'Volleyball', 'Table tennis',
  'Lawn tennis', 'Padel', 'Squash', 'Pickleball', 'Swimming', 'Pool',
] as const;

/**
 * Match ("activity"): recruiting ⇄ full → played; → cancelled. Owned by the sports module.
 * Players join by request in a private DM with the organizer: an accepted request fills one spot
 * and joins the game's group chat (`matchChat.ts`). A player can leave; the organizer can remove a
 * player (frees the spot). If the organizer leaves, the player accepted first becomes the organizer;
 * if no accepted player is left, the game is `cancelled` (hidden everywhere).
 */
export const matchStatus = z.enum(['recruiting', 'full', 'played', 'cancelled']);
export type MatchStatus = z.infer<typeof matchStatus>;

/**
 * A person in a game, by first name only. Never an enrollment number or email. Same shape as a
 * ride member: `isOrganizer` marks the organizer, `requestId` (for "Remove",
 * `POST /api/sports/requests/:id/remove`) is only sent to the organizer, and only on players.
 */
export const matchMember = rideMember;
export type MatchMember = RideMember;

export const match = z.object({
  id: z.string(),
  sport: z.enum(SPORTS),
  startsAt: z.string(),
  playersTotal: z.number().int().min(2).max(30),
  /** Players in so far: the organizer, the ones they brought, and accepted requests. */
  playersIn: z.number().int().min(1),
  venue: z.string().optional(),
  level: z.string().optional(),
  status: matchStatus,
  /** The organizer's first name. Never an enrollment number or email. */
  organizer: z.object({ name: z.string().min(1).max(40) }),
  /**
   * Who's playing on the app: the organizer first, then accepted players in the order they were
   * accepted. First names only. `members[1]` is who becomes the organizer if the organizer leaves.
   */
  members: z.array(matchMember),
  /** Players in without the app: the ones the organizer said they'd bring (`playersIn` counts them). */
  guests: z.number().int().nonnegative(),
  isMine: z.boolean(),
  /** Always `none` on my own match. Withdrawn or left shows as `none`. */
  myRequest: myJoinRequest,
  /** My DM with the current organizer about this match, if one exists (never set on my own match). */
  conversationId: z.string().nullable(),
  /** I'm the organizer or an accepted player, so I can open the game's group chat (`/games/:id/chat`). */
  inGroupChat: z.boolean(),
});
export type Match = z.infer<typeof match>;

export const createMatchInput = z.object({
  sport: z.enum(SPORTS),
  startsAt: z.string(),
  playersTotal: z.number().int().min(2).max(30),
  playersAlreadyIn: z.number().int().min(1),
}).refine((v) => v.playersAlreadyIn < v.playersTotal, { message: 'Need at least one more player' });
export type CreateMatchInput = z.infer<typeof createMatchInput>;

/**
 * Lost & Found item: `open → resolved` (the poster marks it "Got it back" / "Returned"). An open
 * item more than `LOST_ITEM_MAX_AGE_MS` old reads as `expired` and is hidden; a resolved one stays
 * visible for `RESOLVED_LOST_ITEM_VISIBLE_MS`, then is hidden (`isLostItemVisible`).
 */
export const lostItemStatus = z.enum(['open', 'resolved', 'expired']);
export type LostItemStatus = z.infer<typeof lostItemStatus>;

export const LOST_WHAT_MAX = 80;
export const LOST_WHERE_MAX = 80;
export const LOST_CHECK_MAX = 120;
export const LOST_ANSWER_MAX = 200;
/** Photos per item (uploaded through the shared media flow, `media.ts`). */
export const LOST_MAX_PHOTOS = 1;
export const LOST_ITEM_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const RESOLVED_LOST_ITEM_VISIBLE_MS = 3 * 24 * 60 * 60 * 1000;

export const lostItem = z.object({
  id: z.string(),
  kind: z.enum(['lost', 'found']),
  what: z.string().max(LOST_WHAT_MAX),
  /** Free text: where it was lost or found. */
  where: z.string().max(LOST_WHERE_MAX),
  /** When it was lost or found. */
  when: z.string(),
  /** The item's photo (`/media/<id>.jpg`), or none. At most `LOST_MAX_PHOTOS`. */
  photoUrls: z.array(z.string().min(1)).max(LOST_MAX_PHOTOS),
  /** Found items only: people who say it's theirs answer it privately in the DM. */
  checkQuestion: z.string().max(LOST_CHECK_MAX).optional(),
  /** "Anonymous", or first name (+ course / year if allowed). Never an enrollment number or email. */
  author: publicAuthor,
  status: lostItemStatus,
  createdAt: z.string(),
  resolvedAt: z.string().optional(),
  isMine: z.boolean(),
  /** My DM with the poster about this item, if one exists (never set on my own item). */
  conversationId: z.string().nullable(),
});
export type LostItem = z.infer<typeof lostItem>;

export const createLostItemInput = z.object({
  kind: z.enum(['lost', 'found']),
  what: z.string().trim().min(1).max(LOST_WHAT_MAX),
  where: z.string().trim().min(1).max(LOST_WHERE_MAX),
  when: z.iso.datetime({ offset: true }),
  /** Found items only; ignored for lost ones. */
  checkQuestion: z.string().trim().max(LOST_CHECK_MAX).optional(),
  /** Staff and faculty always post anonymously (they have no enrollment number to show). */
  anonymous: z.boolean(),
  /** Ready photo uploads (purpose `lost`), attached with the item in one go. */
  photoIds: z.array(z.uuid()).max(LOST_MAX_PHOTOS).optional(),
});
export type CreateLostItemInput = z.infer<typeof createLostItemInput>;

/** "This is mine" / "I found it": opens a DM with the poster. `answer` is required when the item has a check question. */
export const contactLostItemInput = z.object({
  answer: z.string().trim().min(1).max(LOST_ANSWER_MAX).optional(),
});
export type ContactLostItemInput = z.infer<typeof contactLostItemInput>;

/** Open items for 30 days; resolved ones for 3 days after `resolvedAt`. */
export function lostItemStatusAt(item: { status: 'open' | 'resolved'; createdAt: string }, now: Date): LostItemStatus {
  if (item.status === 'resolved') return 'resolved';
  return now.getTime() - new Date(item.createdAt).getTime() > LOST_ITEM_MAX_AGE_MS ? 'expired' : 'open';
}

export function isLostItemVisible(item: Pick<LostItem, 'status' | 'resolvedAt'>, now: Date): boolean {
  if (item.status === 'open') return true;
  if (item.status === 'resolved' && item.resolvedAt) {
    return now.getTime() - new Date(item.resolvedAt).getTime() <= RESOLVED_LOST_ITEM_VISIBLE_MS;
  }
  return false;
}
