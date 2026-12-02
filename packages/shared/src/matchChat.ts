import { z } from 'zod';
import { matchMember, matchStatus, SPORTS } from './explore';
import { DM_MAX_LENGTH } from './messages';
import { rideChatMessageKind } from './rideChat';

/**
 * A game's group chat (docs/TECH.md → State machines → Game group chat). One per match, owned by
 * the sports module; the twin of a ride's group chat (`rideChat.ts`). Its members are the game's
 * current organizer and accepted players, nobody else: someone who leaves or is removed loses
 * access at once (404), and a player joins the moment the organizer accepts their request. Asking
 * to join stays a private one-to-one DM with the organizer.
 * - Writable while the game is upcoming (recruiting or full, until 2 h after the start); read-only
 *   after that (`canSend`). A cancelled game's chat is gone (404).
 * - First names only, like the rest of Sports. Never an enrollment number or email.
 * - Events are lines in the chat: someone joined, left or was removed, or became the organizer
 *   (`host`). Same kinds as a ride chat.
 */
export const matchChatMessageKind = rideChatMessageKind;
export type MatchChatMessageKind = z.infer<typeof matchChatMessageKind>;

export const matchChatMessage = z.object({
  id: z.string(),
  matchId: z.string(),
  /** `text`: a message. Otherwise an event about `from`: joined, left, was removed, is now the organizer. */
  kind: matchChatMessageKind,
  /** First name of the sender (or of the person the event is about). */
  from: z.string().min(1).max(40),
  /** I sent it (or the event is about me). */
  mine: z.boolean(),
  /** The message (`kind: 'text'`); null for events. */
  text: z.string().max(DM_MAX_LENGTH).nullable(),
  sentAt: z.string(),
});
export type MatchChatMessage = z.infer<typeof matchChatMessage>;

export const matchChat = z.object({
  /** The match's id: the chat lives at `/api/sports/matches/:matchId/chat`. */
  matchId: z.string(),
  match: z.object({
    sport: z.enum(SPORTS),
    startsAt: z.string(),
    playersTotal: z.number().int(),
    /** The organizer, the players they brought, and accepted players. */
    playersIn: z.number().int(),
    status: matchStatus,
  }),
  /** The organizer first, then players in the order they were accepted (`requestId` for the organizer only). */
  members: z.array(matchMember),
  /** I'm the organizer: I can remove players. */
  amOrganizer: z.boolean(),
  lastMessage: matchChatMessage.nullable(),
  /** Messages and events from others since I last opened the chat. */
  unread: z.number().int().nonnegative(),
  /** Last message, else when the game was created. */
  updatedAt: z.string(),
  /** False once the game is over (2 h after the start). */
  canSend: z.boolean(),
});
export type MatchChat = z.infer<typeof matchChat>;

export const sendMatchChatInput = z.object({ text: z.string().trim().min(1).max(DM_MAX_LENGTH) });
export type SendMatchChatInput = z.infer<typeof sendMatchChatInput>;
