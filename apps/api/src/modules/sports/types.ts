import type { JoinRequestStatus, Match, MatchStatus } from '@circle/shared';

/** A match as stored. The organizer is a random author id, which never leaves the server. */
export interface MatchRecord {
  id: string;
  organizerAuthorId: string;
  sport: Match['sport'];
  startsAt: Date;
  playersTotal: number;
  /** The organizer plus the players they brought. */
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
