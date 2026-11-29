import type { JoinRequestStatus, MatchStatus } from '@circle/shared';
import type { MatchRecord, NewMatch, NewRequest, RequestRecord } from './types';

/** Writes allowed while a match row is locked (see `SportsRepository.withLockedMatch`). */
export interface LockedMatchTx {
  /** Guarded like `SportsRepository.updateRequestStatus`. */
  updateRequestStatus(id: string, from: JoinRequestStatus, to: JoinRequestStatus, decidedAt: Date | null): Promise<RequestRecord | null>;
  /** Sets the locked match's status if it is still `from`. Returns whether it changed. */
  updateMatchStatus(from: MatchStatus, to: MatchStatus): Promise<boolean>;
}

export interface SportsRepository {
  /** Inserts a `recruiting` match. */
  insertMatch(match: NewMatch): Promise<MatchRecord>;
  findMatch(id: string): Promise<MatchRecord | null>;
  /** recruiting / full matches starting after `since`. */
  listUpcoming(since: Date): Promise<MatchRecord[]>;
  /** recruiting / full matches starting after `since` that the account organizes or has an accepted request in. */
  listUpcomingFor(accountId: string, since: Date): Promise<MatchRecord[]>;
  listByOrganizer(organizerAccountId: string): Promise<MatchRecord[]>;

  findRequest(id: string): Promise<RequestRecord | null>;
  findRequestFor(matchId: string, playerAccountId: string): Promise<RequestRecord | null>;
  /** The player's requests on any of `matchIds`. */
  listRequestsByPlayer(playerAccountId: string, matchIds: readonly string[]): Promise<RequestRecord[]>;
  /** Inserts a `requested` request; null when the (match, player) already has one. */
  insertRequest(request: NewRequest): Promise<RequestRecord | null>;
  /**
   * Sets the status only if it is still `from` (no lost updates). Returns the updated row, or
   * null when the request is missing or changed meanwhile.
   */
  updateRequestStatus(id: string, from: JoinRequestStatus, to: JoinRequestStatus, decidedAt: Date | null): Promise<RequestRecord | null>;

  /**
   * Runs `work` in one transaction with the match row locked (Postgres: `SELECT … FOR UPDATE`),
   * passing the match as of the lock (incl. a fresh `acceptedCount`). If `work` throws,
   * everything rolls back. Concurrent calls for the same match run one after the other, so two
   * accepts can't both take the last spot. Returns null (without running `work`) for an unknown match.
   */
  withLockedMatch<T>(matchId: string, work: (match: MatchRecord, tx: LockedMatchTx) => Promise<T>): Promise<T | null>;
}
