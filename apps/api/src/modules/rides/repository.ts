import type { JoinRequestStatus, RideStatus } from '@circle/shared';
import type {
  NewRide,
  NewRideChatMessage,
  NewSeatRequest,
  RideChatMessageRecord,
  RideChatOverview,
  RideRecord,
  SeatRequestRecord,
} from './types';

/** Writes allowed while a ride row is locked (see `RidesRepository.withLockedRide`). */
export interface LockedRideTx {
  /** Guarded like `RidesRepository.updateRequestStatus`. */
  updateRequestStatus(id: string, from: JoinRequestStatus, to: JoinRequestStatus, decidedAt: Date | null): Promise<SeatRequestRecord | null>;
  /**
   * Sets the locked ride's status if it is still `from`. Returns whether it changed. `at` stamps
   * when it was cancelled (for the chat clean-up).
   */
  updateRideStatus(from: RideStatus, to: RideStatus, at?: Date): Promise<boolean>;
  /** Hands the locked ride to a new owner (host) if `from` still owns it. Returns whether it changed. */
  setOwner(from: string, to: string): Promise<boolean>;
  /** The locked ride's accepted requests, in the order they were accepted (current as of the lock). */
  listAccepted(): Promise<SeatRequestRecord[]>;
  /**
   * Declines every still-`requested` request on the locked ride with `declinedBecauseFull`
   * (the last seat was taken). Returns the declined riders' author ids.
   */
  declineWaiting(decidedAt: Date): Promise<string[]>;
  /**
   * Declines every still-`requested` request on the locked ride with `declinedBecauseHostLeft`
   * (the host left). Returns the declined riders' author ids.
   */
  declineWaitingBecauseHostLeft(decidedAt: Date): Promise<string[]>;
  /** Adds a line (message or event) to the locked ride's group chat. */
  insertChatMessage(m: Omit<NewRideChatMessage, 'rideId'>): Promise<RideChatMessageRecord>;
}

export interface RidesRepository {
  insertRide(ride: NewRide): Promise<RideRecord>;
  findRide(id: string): Promise<RideRecord | null>;
  /** open / full / closed rides departing after `since`, soonest first. */
  listUpcoming(since: Date): Promise<RideRecord[]>;
  /** Upcoming rides (as above) the author owns or has an accepted request in, soonest first. */
  listUpcomingFor(authorId: string, since: Date): Promise<RideRecord[]>;
  listByOwner(ownerAuthorId: string): Promise<RideRecord[]>;

  findRequest(id: string): Promise<SeatRequestRecord | null>;
  findRequestFor(rideId: string, riderAuthorId: string): Promise<SeatRequestRecord | null>;
  /** The rider's requests on any of `rideIds`. */
  listRequestsByRider(riderAuthorId: string, rideIds: readonly string[]): Promise<SeatRequestRecord[]>;
  /** Accepted requests on any of `rideIds`, in the order they were accepted. */
  listAccepted(rideIds: readonly string[]): Promise<SeatRequestRecord[]>;
  /** Inserts a `requested` request; null when the (ride, rider) already has one. */
  insertRequest(request: NewSeatRequest): Promise<SeatRequestRecord | null>;
  /**
   * Sets the status only if it is still `from` (no lost updates) and clears `declinedBecauseFull`
   * and `declinedBecauseHostLeft`. Returns the updated row, or null when the request is missing or
   * changed meanwhile.
   */
  updateRequestStatus(id: string, from: JoinRequestStatus, to: JoinRequestStatus, decidedAt: Date | null): Promise<SeatRequestRecord | null>;

  // Group chats. Lines are only ever added under the ride lock (`LockedRideTx.insertChatMessage`).
  /**
   * Rides whose group chat the author is in (they own it or hold an accepted seat), not cancelled
   * and departing after `since`. Any order.
   */
  listChatRidesFor(authorId: string, since: Date): Promise<RideRecord[]>;
  /** The ride's chat lines, oldest first. */
  listChatMessages(rideId: string): Promise<RideChatMessageRecord[]>;
  /** ride id → the author's overview, for each of `rideIds`. */
  chatOverviews(rideIds: readonly string[], authorId: string): Promise<Map<string, RideChatOverview>>;
  /** Moves the author's read cursor in the ride's chat forward to `at` (never backwards). */
  advanceChatRead(rideId: string, authorId: string, at: Date): Promise<void>;

  /**
   * Runs `work` in one transaction with the ride row locked (Postgres: `SELECT … FOR UPDATE`),
   * passing the ride as of the lock (incl. a fresh `acceptedCount`). If `work` throws, everything
   * rolls back. Concurrent calls for the same ride run one after the other, so two accepts can't
   * both take the last seat. Returns null (without running `work`) for an unknown ride.
   */
  withLockedRide<T>(rideId: string, work: (ride: RideRecord, tx: LockedRideTx) => Promise<T>): Promise<T | null>;

  // Chat clean-up (docs/TECH.md decision 45): only the group chat, never the ride row.
  /** Of `ids`, the rides over before `cutoff`: departed, or cancelled before it. */
  endedAmong(ids: readonly string[], cutoff: Date): Promise<string[]>;
  /** Rides over before `cutoff` that still have group chat lines. */
  endedWithChat(cutoff: Date): Promise<string[]>;
  /** Deletes the group chat lines and read cursors of `ids`. */
  eraseChats(ids: readonly string[]): Promise<void>;

}
