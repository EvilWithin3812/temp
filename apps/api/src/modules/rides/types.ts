import type { JoinRequestStatus, Ride, RideChatMessageKind, RideStatus } from '@circle/shared';

/**
 * A ride as stored. The owner (the host) is a random author id, which never leaves the server. The
 * owner can change: when the host leaves, the rider accepted first becomes the owner.
 */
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
  /** Declined automatically because the host left the ride. Only ever true while `declined`. */
  declinedBecauseHostLeft: boolean;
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

/**
 * A line in a ride's group chat. `text`: a message by `authorId`. Otherwise an event about
 * `authorId` (joined, left, was removed, became the host), with no text.
 */
export interface RideChatMessageRecord {
  id: string;
  rideId: string;
  authorId: string;
  kind: RideChatMessageKind;
  /** Set for `text`, null for events. */
  text: string | null;
  sentAt: Date;
}

export type NewRideChatMessage = Omit<RideChatMessageRecord, 'id'>;

/** One member's view of a group chat: its newest line and how many lines by others are unread. */
export interface RideChatOverview {
  lastMessage: RideChatMessageRecord | null;
  /** Lines by others sent after the member's read cursor (none yet: every line by others). */
  unread: number;
}
