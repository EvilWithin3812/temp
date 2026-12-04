import { z } from 'zod';
import { rideMember, rideStatus } from './explore';
import { DM_MAX_LENGTH } from './messages';

/**
 * A ride's group chat (docs/TECH.md → State machines → Ride group chat). One per ride, owned by the
 * rides module. Its members are the ride's current host and accepted riders, nobody else: someone
 * who leaves or is removed loses access at once (404), and a rider joins the moment the host
 * accepts their seat request. Asking for a seat stays a private one-to-one DM with the host.
 * - Writable while the ride is upcoming (open, full or closed, until 2 h after departure); read-only
 *   after that (`canSend`). A cancelled ride's chat is gone (404).
 * - First names only, like the rest of Rides. Never an enrollment number or email.
 * - Events are lines in the chat: someone joined, left or was removed, or became the host.
 */
export const RIDE_CHAT_EVENTS = ['joined', 'left', 'removed', 'host'] as const;
export const rideChatMessageKind = z.enum(['text', ...RIDE_CHAT_EVENTS]);
export type RideChatMessageKind = z.infer<typeof rideChatMessageKind>;

export const rideChatMessage = z.object({
  id: z.string(),
  rideId: z.string(),
  /** `text`: a message. Otherwise an event about `from`: joined, left, was removed, is now the host. */
  kind: rideChatMessageKind,
  /** First name of the sender (or of the person the event is about). */
  from: z.string().min(1).max(40),
  /** I sent it (or the event is about me). */
  mine: z.boolean(),
  /** The message (`kind: 'text'`); null for events. */
  text: z.string().max(DM_MAX_LENGTH).nullable(),
  sentAt: z.string(),
});
export type RideChatMessage = z.infer<typeof rideChatMessage>;

export const rideChat = z.object({
  /** The ride's id: the chat lives at `/api/rides/:rideId/chat`. */
  rideId: z.string(),
  ride: z.object({
    direction: z.enum(['leaving', 'returning']),
    destination: z.string(),
    departAt: z.string(),
    seatsTotal: z.number().int(),
    /** Host + accepted riders. */
    seatsTaken: z.number().int(),
    status: rideStatus,
  }),
  /** The host first, then riders in the order they were accepted (`requestId` for the host only). */
  members: z.array(rideMember),
  /** I'm the host: I can remove riders. */
  amHost: z.boolean(),
  lastMessage: rideChatMessage.nullable(),
  /** Messages and events from others since I last opened the chat. */
  unread: z.number().int().nonnegative(),
  /** Last message, else when the ride was created. */
  updatedAt: z.string(),
  /** False once the ride has left (2 h after departure) or is completed. */
  canSend: z.boolean(),
});
export type RideChat = z.infer<typeof rideChat>;

export const sendRideChatInput = z.object({ text: z.string().trim().min(1).max(DM_MAX_LENGTH) });
export type SendRideChatInput = z.infer<typeof sendRideChatInput>;
