import type { JoinRequestStatus, RideStatus } from '@circle/shared';
import type { NewRide, NewSeatRequest, RideRecord, SeatRequestRecord } from './types';

/** Writes allowed while a ride row is locked (see `RidesRepository.withLockedRide`). */
export interface LockedRideTx {
  /** Guarded like `RidesRepository.updateRequestStatus`. */
  updateRequestStatus(id: string, from: JoinRequestStatus, to: JoinRequestStatus, decidedAt: Date | null): Promise<SeatRequestRecord | null>;
  /** Sets the locked ride's status if it is still `from`. Returns whether it changed. */
  updateRideStatus(from: RideStatus, to: RideStatus): Promise<boolean>;
  /**
   * Declines every still-`requested` request on the locked ride with `declinedBecauseFull`
   * (the last seat was taken). Returns the declined riders' author ids.
   */
  declineWaiting(decidedAt: Date): Promise<string[]>;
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
   * Sets the status only if it is still `from` (no lost updates) and clears `declinedBecauseFull`.
   * Returns the updated row, or null when the request is missing or changed meanwhile.
   */
  updateRequestStatus(id: string, from: JoinRequestStatus, to: JoinRequestStatus, decidedAt: Date | null): Promise<SeatRequestRecord | null>;

  /**
   * Runs `work` in one transaction with the ride row locked (Postgres: `SELECT … FOR UPDATE`),
   * passing the ride as of the lock (incl. a fresh `acceptedCount`). If `work` throws, everything
   * rolls back. Concurrent calls for the same ride run one after the other, so two accepts can't
   * both take the last seat. Returns null (without running `work`) for an unknown ride.
   */
  withLockedRide<T>(rideId: string, work: (ride: RideRecord, tx: LockedRideTx) => Promise<T>): Promise<T | null>;
}
