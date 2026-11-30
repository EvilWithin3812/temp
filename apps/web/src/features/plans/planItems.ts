import type { Match, Ride } from '@circle/shared';
import { clock, dayLabel } from '../../lib/format';
import { ownerName, seatsTaken } from '../explore/rideView';

/**
 * One row of the Plans list: an upcoming ride or match I own or was accepted into. There are no
 * group chats, so a row opens the DM with the owner / organizer (rider, player) or my requests in
 * Messages (owner, organizer).
 */
export type PlanItem =
  | { kind: 'ride'; key: string; startsAt: string; ride: Ride }
  | { kind: 'match'; key: string; startsAt: string; match: Match };

/** My upcoming rides and matches, merged by start time (soonest first). */
export function mergePlanItems(rides: Ride[], matches: Match[]): PlanItem[] {
  const items: PlanItem[] = [
    ...rides.map((ride): PlanItem => ({ kind: 'ride', key: `ride:${ride.id}`, startsAt: ride.departAt, ride })),
    ...matches.map((match): PlanItem => ({ kind: 'match', key: `match:${match.id}`, startsAt: match.startsAt, match })),
  ];
  return items.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export const MY_REQUESTS_PATH = '/plans?tab=messages';

/** Where a match row goes: the organizer sees requests in Messages, a player opens the DM. */
export function matchHref(m: Pick<Match, 'isMine' | 'conversationId'>): string {
  return !m.isMine && m.conversationId ? `/messages/${m.conversationId}` : MY_REQUESTS_PATH;
}

/** Same for a ride: the owner sees seat requests in Messages, a rider opens the DM. */
export function rideHref(r: Pick<Ride, 'isMine' | 'conversationId'>): string {
  return !r.isMine && r.conversationId ? `/messages/${r.conversationId}` : MY_REQUESTS_PATH;
}

/** Where any row goes. */
export const itemHref = (item: PlanItem) => (item.kind === 'ride' ? rideHref(item.ride) : matchHref(item.match));

/** Whether the row is mine (owner / organizer): shown as "Yours". */
export const itemIsMine = (item: PlanItem) => (item.kind === 'ride' ? item.ride.isMine : item.match.isMine);

/** The next-up card's button: "See requests" for mine, else "Message {name}". */
export function itemActionLabel(item: PlanItem): string {
  if (itemIsMine(item)) return 'See requests';
  return `Message ${item.kind === 'ride' ? ownerName(item.ride) : item.match.organizer.name}`;
}

const when = (iso: string, now?: Date) => `${dayLabel(iso, now)} · ${clock(iso)}`;

export function itemTitle(item: PlanItem): string {
  return item.kind === 'ride' ? item.ride.destination : item.match.sport;
}

/** "Wed 2 Dec · 6:00 PM · 1 of 4 seats" / "Wed 2 Dec · 4:00 PM · 5 of 8". */
export function itemMeta(item: PlanItem, now?: Date): string {
  if (item.kind === 'ride') return `${when(item.startsAt, now)} · ${seatsTaken(item.ride)} of ${item.ride.seatsTotal} seats`;
  return `${when(item.startsAt, now)} · ${item.match.playersIn} of ${item.match.playersTotal}`;
}
