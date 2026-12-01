import type { JoinRequestStatus, Ride, RideStatus } from '@circle/shared';

/** A ride as stored. The owner is a random author id, which never leaves the server. */
export interface RideRecord {
  id: string;
  ownerAuthorId: string;
  direction: Ride['direction'];
  destination: string;
  departAt: Date;
  windowEnd: Date | null;
  /** Counts the owner. */
  seatsTotal: number;
  note: string | null;
  meetPoint: string | null;
  status: RideStatus;
  createdAt: Date;
  /** Count of `accepted` seat requests (computed). Seats taken = 1 (owner) + acceptedCount. */
  acceptedCount: number;
}

export type NewRide = Omit<RideRecord, 'id' | 'acceptedCount'>;

export interface SeatRequestRecord {
  id: string;
  rideId: string;
  riderAuthorId: string;
  status: JoinRequestStatus;
  /** Declined automatically when the ride's last seat was taken. Only ever true while `declined`. */
  declinedBecauseFull: boolean;
  createdAt: Date;
  decidedAt: Date | null;
}

export interface NewSeatRequest {
  rideId: string;
  riderAuthorId: string;
  createdAt: Date;
}

/** What other modules (chat) may know about a ride (via `RidesService.getSummary`). */
export interface RideSummary {
  id: string;
  direction: Ride['direction'];
  destination: string;
  departAt: Date;
  seatsTotal: number;
  /** Owner + accepted riders. */
  seatsTaken: number;
  status: RideStatus;
  ownerAuthorId: string;
}
