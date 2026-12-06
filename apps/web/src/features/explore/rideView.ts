import type { Ride } from '@circle/shared';
import { clock } from '../../lib/format';

/**
 * What a student can do with a ride card or detail, derived (never stored) from the Ride state
 * machine (open ⇄ full, open/full ⇄ closed, → cancelled, → completed) and my side of its seat
 * request (none / requested / accepted / declined / removed; left, withdrawn and promoted show as
 * none; both owned by the rides module).
 *
 * - `yours`: I'm the host; seat requests arrive in Messages, and the group chat is mine to open.
 * - `request`: "Ask for a seat" (files a request and opens the DM with the host). Also after a decline.
 * - `requested`: open that DM ("Requested").
 * - `accepted`: I'm in: open the group chat (or the DM with the host).
 * - `removed`: the host removed me. Final: no way to ask again.
 * - `full`: every seat is taken and I'm not in it. No way to contact the host.
 * - `closed` / `cancelled` / `completed`: muted labels. `completed` also once the departure time
 *   has passed (the server never stores it), unless I'm in the ride or asked for a seat.
 */
export type RideAction = 'yours' | 'request' | 'requested' | 'accepted' | 'removed' | 'full' | 'closed' | 'cancelled' | 'completed';

export function rideAction(ride: Pick<Ride, 'status' | 'isMine' | 'myRequest' | 'departAt'>, now: Date = new Date()): RideAction {
  if (ride.status === 'cancelled') return 'cancelled';
  if (ride.status === 'completed') return 'completed';
  if (ride.isMine) return 'yours';
  if (ride.myRequest === 'accepted') return 'accepted';
  if (ride.myRequest === 'requested') return 'requested';
  if (ride.myRequest === 'removed') return 'removed';
  // Opened late (an old shared link): it has left, so no asking for a seat.
  if (new Date(ride.departAt).getTime() <= now.getTime()) return 'completed';
  switch (ride.status) {
    case 'open':
      return 'request';
    case 'full':
      return 'full';
    case 'closed':
      return 'closed';
  }
}

/**
 * The line at the top of a ride's page when it takes no new riders (left, cancelled, full,
 * closed), so someone arriving from a shared link sees it at once; null otherwise.
 */
export function rideNotice(ride: Pick<Ride, 'status' | 'isMine' | 'myRequest' | 'departAt'>, now: Date = new Date()): string | null {
  switch (rideAction(ride, now)) {
    case 'completed':
      return 'This ride has already left.';
    case 'cancelled':
      return 'This ride was cancelled.';
    case 'full':
      return 'This ride is full. Every seat is taken.';
    case 'closed':
      return 'This ride is closed to new riders.';
    default:
      return null;
  }
}

/**
 * Whether I can leave this ride: I'm in it (the host, or an accepted rider: accepted → left) and it
 * hasn't departed, been cancelled or completed. The same rule lets the host remove a rider. Works
 * for a Ride and for a ride DM subject.
 */
export function canLeaveRide(
  r: { status: Ride['status']; departAt: string; inRide: boolean },
  now: Date = new Date(),
): boolean {
  if (!r.inRide || r.status === 'cancelled' || r.status === 'completed') return false;
  return new Date(r.departAt).getTime() > now.getTime();
}

/**
 * Who becomes the host if the host leaves: the rider accepted first (`members[1]`), or null when
 * nobody else is in it (the ride is then cancelled).
 */
export const nextHostName = (r: Pick<Ride, 'members'>): string | null => r.members.find((m) => !m.isOrganizer)?.name ?? null;

/** A ride's page (`/rides/:id`). */
export const ridePath = (rideId: string) => `/rides/${encodeURIComponent(rideId)}`;
/** The group chat of a ride (`/rides/:id/chat`). Members only: the host and accepted riders. */
export const rideChatPath = (rideId: string) => `/rides/${encodeURIComponent(rideId)}/chat`;

/** Seat counts as both a Ride and a ride DM subject carry them. `seatsTaken` counts the owner. */
export interface SeatCount {
  seatsTotal: number;
  seatsTaken: number;
  status: Ride['status'];
}

/** The owner plus accepted riders (the `members` list), never more than the seats. */
export const seatsTaken = (r: Pick<Ride, 'members' | 'seatsTotal'>) => Math.min(r.members.length, r.seatsTotal);
export const seatCount = (r: Pick<Ride, 'members' | 'seatsTotal' | 'status'>): SeatCount =>
  ({ seatsTotal: r.seatsTotal, seatsTaken: seatsTaken(r), status: r.status });

export const isRideFull = (c: SeatCount) => c.status === 'full' || c.seatsTaken >= c.seatsTotal;

/** Card line: "2 seats left", "1 seat left", "No seats left". */
export function seatsLeftLabel(c: SeatCount): string {
  if (isRideFull(c)) return 'No seats left';
  const left = c.seatsTotal - c.seatsTaken;
  return `${left} seat${left === 1 ? '' : 's'} left`;
}

/** Detail screen and DM strip seat value: "2 left", "Full", "Closed"… */
export function seatStatusLabel(c: SeatCount): string {
  switch (c.status) {
    case 'open':
      return isRideFull(c) ? 'Full' : `${c.seatsTotal - c.seatsTaken} left`;
    case 'full':
      return 'Full';
    case 'closed':
      return 'Closed';
    case 'cancelled':
      return 'Cancelled';
    case 'completed':
      return 'Left';
  }
}

/** The host's first name (members always start with the host). */
export const ownerName = (r: Pick<Ride, 'members'>) => r.members.find((m) => m.isOrganizer)?.name ?? 'the host';

/** "5:30 AM" → { time: "5:30", ampm: "AM" } for the big time-first layout. */
export function splitClock(iso: string): { time: string; ampm: string } {
  const [time = '', ampm = ''] = clock(iso).split(/\s+/);
  return { time, ampm };
}

const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();

/** Card day: "Today", "Tomorrow", "Sat 5". */
export function shortDay(iso: string, now: Date): string {
  const d = new Date(iso);
  const diff = Math.round((startOfDay(d) - startOfDay(now)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${d.getDate()}`;
}

/** Detail eyebrow: "Sat, 5 December". */
export function longDate(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString('en-GB', { weekday: 'short' })}, ${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'long' })}`;
}

/** "To IGI Airport, T3" when leaving campus, "From …" when coming back. */
export const rideHeading = (r: Pick<Ride, 'direction' | 'destination'>) =>
  `${r.direction === 'leaving' ? 'To' : 'From'} ${r.destination}`;

/** "Leaving campus between 5:30 and 6:00", or "Leaving campus at 5:30 AM" for an exact time. */
export function rideTimeLine(r: Pick<Ride, 'direction' | 'destination' | 'departAt' | 'windowEnd'>): string {
  const from = r.direction === 'leaving' ? 'campus' : r.destination;
  if (!r.windowEnd) return `Leaving ${from} at ${clock(r.departAt)}`;
  return `Leaving ${from} between ${splitClock(r.departAt).time} and ${splitClock(r.windowEnd).time}`;
}
