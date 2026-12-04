import type { JoinRequestStatus, Match, MatchChatMessageKind, MatchStatus } from '@circle/shared';

/**
 * A match as stored. The organizer is a random author id, which never leaves the server. The
 * organizer can change: when they leave, the player accepted first becomes the organizer.
 */
export interface MatchRecord {
  id: string;
  organizerAuthorId: string;
  sport: Match['sport'];
  startsAt: Date;
  playersTotal: number;
  /**
   * The organizer plus the players they brought (guests). Unchanged by a hand-over: the old organizer
   * leaves and the new one (an accepted player until then) takes their place in this count.
   */
  playersAlreadyIn: number;
  venue: string | null;
  level: string | null;
  status: MatchStatus;
  createdAt: Date;
  /** Count of `accepted` join requests (computed). playersIn = playersAlreadyIn + acceptedCount. */
  acceptedCount: number;
}

export type NewMatch = Omit<MatchRecord, 'id' | 'status' | 'acceptedCount'>;

export interface RequestRecord {
  id: string;
  matchId: string;
  playerAuthorId: string;
  status: JoinRequestStatus;
  /** Declined automatically because the organizer left the game. Only ever true while `declined`. */
  declinedBecauseHostLeft: boolean;
  createdAt: Date;
  decidedAt: Date | null;
}

export interface NewRequest {
  matchId: string;
  playerAuthorId: string;
  createdAt: Date;
}

/** What other modules (chat) may know about a match (via `SportsService.getSummary`). */
export interface MatchSummary {
  id: string;
  sport: Match['sport'];
  startsAt: Date;
  playersTotal: number;
  playersIn: number;
  status: MatchStatus;
  organizerAuthorId: string;
}

/**
 * A line in a game's group chat. `text`: a message by `authorId`. Otherwise an event about
 * `authorId` (joined, left, was removed, became the organizer), with no text.
 */
export interface MatchChatMessageRecord {
  id: string;
  matchId: string;
  authorId: string;
  kind: MatchChatMessageKind;
  /** Set for `text`, null for events. */
  text: string | null;
  sentAt: Date;
}

export type NewMatchChatMessage = Omit<MatchChatMessageRecord, 'id'>;

/** One member's view of a group chat: its newest line and how many lines by others are unread. */
export interface MatchChatOverview {
  lastMessage: MatchChatMessageRecord | null;
  /** Lines by others sent after the member's read cursor (none yet: every line by others). */
  unread: number;
}
