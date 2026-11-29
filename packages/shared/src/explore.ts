import { z } from 'zod';
import { enrollmentNumber, planMember, publicAuthor } from './authors';

/** Ride: open ⇄ full, open/full ⇄ closed, → cancelled, → completed. Owned by the rides module. */
export const rideStatus = z.enum(['open', 'full', 'closed', 'cancelled', 'completed']);
export type RideStatus = z.infer<typeof rideStatus>;

export const ride = z.object({
  id: z.string(),
  direction: z.enum(['leaving', 'returning']),
  destination: z.string(),
  /** ISO start of the departure window; `windowEnd` is set for a 30-min window. */
  departAt: z.string(),
  windowEnd: z.string().optional(),
  seatsTotal: z.number().int().min(1).max(6),
  members: z.array(planMember),
  note: z.string().max(200).optional(),
  meetPoint: z.string().optional(),
  status: rideStatus,
  joinedByMe: z.boolean(),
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
  .extend({ title: z.string().trim().min(1).max(80) });
export type CreateListingInput = z.infer<typeof createListingInput>;

export const SPORTS = [
  'Badminton', 'Football', 'Cricket', 'Basketball', 'Volleyball', 'Table tennis',
  'Lawn tennis', 'Padel', 'Squash', 'Pickleball', 'Swimming', 'Pool',
] as const;

/**
 * Match ("activity"): recruiting ⇄ full → played; → cancelled. Owned by the sports module.
 * Players join by request: a request the organizer accepts fills one spot (see `./sports`).
 */
export const matchStatus = z.enum(['recruiting', 'full', 'played', 'cancelled']);
export type MatchStatus = z.infer<typeof matchStatus>;

/** My side of a match's join request. `none` = never asked (or withdrew). */
export const myJoinRequest = z.enum(['none', 'requested', 'accepted', 'declined']);
export type MyJoinRequest = z.infer<typeof myJoinRequest>;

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
  /** The organizer's chosen display name ("Kabir" / "Kabir M."). Never an enrollment number or email. */
  organizer: z.object({ name: z.string().min(1).max(40) }),
  isMine: z.boolean(),
  /** Always `none` on my own match. */
  myRequest: myJoinRequest,
  /** My DM with the organizer about this match, if one exists (never set on my own match). */
  conversationId: z.string().nullable(),
});
export type Match = z.infer<typeof match>;

export const createMatchInput = z.object({
  sport: z.enum(SPORTS),
  startsAt: z.string(),
  playersTotal: z.number().int().min(2).max(30),
  playersAlreadyIn: z.number().int().min(1),
}).refine((v) => v.playersAlreadyIn < v.playersTotal, { message: 'Need at least one more player' });
export type CreateMatchInput = z.infer<typeof createMatchInput>;

/** Lost: open → resolved / expired. Found: open → claim_pending → returned (or back to open); → expired. */
export const lostItemStatus = z.enum(['open', 'claim_pending', 'resolved', 'returned', 'expired']);
export const lostItem = z.object({
  id: z.string(),
  kind: z.enum(['lost', 'found']),
  what: z.string().max(80),
  where: z.string().max(80),
  when: z.string(),
  imageLabel: z.string().optional(),
  checkQuestion: z.string().max(120).optional(),
  author: publicAuthor,
  status: lostItemStatus,
  replyCount: z.number().int().nonnegative(),
  isMine: z.boolean(),
});
export type LostItem = z.infer<typeof lostItem>;

export const createLostItemInput = z.object({
  kind: z.enum(['lost', 'found']),
  what: z.string().trim().min(1).max(80),
  where: z.string().trim().min(1).max(80),
  when: z.string(),
  imageLabel: z.string().optional(),
  checkQuestion: z.string().trim().max(120).optional(),
  anonymous: z.boolean(),
});
export type CreateLostItemInput = z.infer<typeof createLostItemInput>;
