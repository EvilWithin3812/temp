import type { PlanMember, Ride } from '@circle/shared';
import { clock } from '../../lib/format';

/**
 * What a student can do with a ride, derived from the Ride state machine
 * (open ⇄ full, open/full ⇄ closed, → cancelled, → completed; owned by the rides module)
 * plus whether they're already in it. Screens switch on this, never on raw flags.
 */
export type RideAction = 'join' | 'open_chat' | 'full' | 'closed' | 'cancelled' | 'completed';

export function rideAction(ride: Pick<Ride, 'status' | 'joinedByMe'>): RideAction {
  if (ride.status === 'cancelled') return 'cancelled';
  if (ride.joinedByMe) return 'open_chat';
  switch (ride.status) {
    case 'open':
      return 'join';
    case 'full':
      return 'full';
    case 'closed':
      return 'closed';
    case 'completed':
      return 'completed';
  }
}

export const seatsTaken = (r: Pick<Ride, 'members' | 'seatsTotal'>) => Math.min(r.members.length, r.seatsTotal);
export const seatsLeft = (r: Pick<Ride, 'members' | 'seatsTotal'>) => r.seatsTotal - seatsTaken(r);

/** Card line: "2 seats left", "1 seat left", "No seats left". */
export function seatsLeftLabel(r: Pick<Ride, 'members' | 'seatsTotal'>): string {
  const left = seatsLeft(r);
  if (left <= 0) return 'No seats left';
  return `${left} seat${left === 1 ? '' : 's'} left`;
}

/** Detail screen's seat value: "2 left", "Full", "Closed"… */
export function seatStatusLabel(r: Pick<Ride, 'members' | 'seatsTotal' | 'status'>): string {
  switch (r.status) {
    case 'open':
      return seatsLeft(r) > 0 ? `${seatsLeft(r)} left` : 'Full';
    case 'full':
      return 'Full';
    case 'closed':
      return 'Closed';
    case 'cancelled':
      return 'Cancelled';
    case 'completed':
      return 'Done';
  }
}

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

/** 1 → "1st", 2 → "2nd", 3 → "3rd", 4 → "4th". */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

/**
 * The line under a rider's first name. Only fields the member allowed are present
 * (docs/PRODUCT.md → Privacy), so this just joins what's there.
 */
export function memberMeta(m: PlanMember): string {
  return [m.course, m.year !== undefined && `${ordinal(m.year)} year`, m.isOrganizer && 'organizer'].filter(Boolean).join(' · ');
}
