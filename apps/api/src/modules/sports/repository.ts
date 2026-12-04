import type { JoinRequestStatus, MatchStatus } from '@circle/shared';
import type {
  MatchChatMessageRecord,
  MatchChatOverview,
  MatchRecord,
  NewMatch,
  NewMatchChatMessage,
  NewRequest,
  RequestRecord,
} from './types';

/** Writes allowed while a match row is locked (see `SportsRepository.withLockedMatch`). */
export interface LockedMatchTx {
  /** Guarded like `SportsRepository.updateRequestStatus`. */
  updateRequestStatus(id: string, from: JoinRequestStatus, to: JoinRequestStatus, decidedAt: Date | null): Promise<RequestRecord | null>;
  /** Sets the locked match's status if it is still `from`. Returns whether it changed. */
  /** `at` stamps when it was cancelled (for the chat clean-up). */
  updateMatchStatus(from: MatchStatus, to: MatchStatus, at?: Date): Promise<boolean>;
  /** Hands the locked match to a new organizer if `from` still organizes it. Returns whether it changed. */
  setOrganizer(from: string, to: string): Promise<boolean>;
  /** The locked match's accepted requests, in the order they were accepted (current as of the lock). */
  listAccepted(): Promise<RequestRecord[]>;
  /**
   * Declines every still-`requested` request on the locked match with `declinedBecauseHostLeft`
   * (the organizer left). Returns the declined players' author ids.
   */
  declineWaitingBecauseHostLeft(decidedAt: Date): Promise<string[]>;
  /** Adds a line (message or event) to the locked match's group chat. */
  insertChatMessage(m: Omit<NewMatchChatMessage, 'matchId'>): Promise<MatchChatMessageRecord>;
}

export interface SportsRepository {
  /** Inserts a `recruiting` match. */
  insertMatch(match: NewMatch): Promise<MatchRecord>;
  findMatch(id: string): Promise<MatchRecord | null>;
  /** recruiting / full matches starting after `since`. */
  listUpcoming(since: Date): Promise<MatchRecord[]>;
  /** recruiting / full matches starting after `since` that the author organizes or has an accepted request in. */
  listUpcomingFor(authorId: string, since: Date): Promise<MatchRecord[]>;
  listByOrganizer(organizerAuthorId: string): Promise<MatchRecord[]>;

  findRequest(id: string): Promise<RequestRecord | null>;
  findRequestFor(matchId: string, playerAuthorId: string): Promise<RequestRecord | null>;
  /** The player's requests on any of `matchIds`. */
  listRequestsByPlayer(playerAuthorId: string, matchIds: readonly string[]): Promise<RequestRecord[]>;
  /** Accepted requests on any of `matchIds`, in the order they were accepted. */
  listAccepted(matchIds: readonly string[]): Promise<RequestRecord[]>;
  /** Inserts a `requested` request; null when the (match, player) already has one. */
  insertRequest(request: NewRequest): Promise<RequestRecord | null>;
  /**
   * Sets the status only if it is still `from` (no lost updates) and clears
   * `declinedBecauseHostLeft`. Returns the updated row, or null when the request is missing or
   * changed meanwhile.
   */
  updateRequestStatus(id: string, from: JoinRequestStatus, to: JoinRequestStatus, decidedAt: Date | null): Promise<RequestRecord | null>;

  // Group chats. Lines are only ever added under the match lock (`LockedMatchTx.insertChatMessage`).
  /**
   * Matches whose group chat the author is in (they organize it or hold an accepted spot), not
   * cancelled and starting after `since`. Any order.
   */
  listChatMatchesFor(authorId: string, since: Date): Promise<MatchRecord[]>;
  /** The match's chat lines, oldest first. */
  listChatMessages(matchId: string): Promise<MatchChatMessageRecord[]>;
  /** match id → the author's overview, for each of `matchIds`. */
  chatOverviews(matchIds: readonly string[], authorId: string): Promise<Map<string, MatchChatOverview>>;
  /** Moves the author's read cursor in the match's chat forward to `at` (never backwards). */
  advanceChatRead(matchId: string, authorId: string, at: Date): Promise<void>;

  /**
   * Runs `work` in one transaction with the match row locked (Postgres: `SELECT … FOR UPDATE`),
   * passing the match as of the lock (incl. a fresh `acceptedCount`). If `work` throws,
   * everything rolls back. Concurrent calls for the same match run one after the other, so two
   * accepts can't both take the last spot. Returns null (without running `work`) for an unknown match.
   */
  withLockedMatch<T>(matchId: string, work: (match: MatchRecord, tx: LockedMatchTx) => Promise<T>): Promise<T | null>;

  // Chat clean-up (docs/TECH.md decision 45): only the group chat, never the match row.
  /** Of `ids`, the matches over before `cutoff`: started, or cancelled before it. */
  endedAmong(ids: readonly string[], cutoff: Date): Promise<string[]>;
  /** Matches over before `cutoff` that still have group chat lines. */
  endedWithChat(cutoff: Date): Promise<string[]>;
  /** Deletes the group chat lines and read cursors of `ids`. */
  eraseChats(ids: readonly string[]): Promise<void>;
}
