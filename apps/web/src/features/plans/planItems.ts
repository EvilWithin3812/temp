import type { Match, Ride } from '@circle/shared';
import { clock, dayLabel } from '../../lib/format';
import { ownerName, rideChatPath, seatsTaken } from '../explore/rideView';

/**
 * One row of the Plans list: an upcoming ride or match I host / organize or was accepted into. A
 * ride opens its group chat (host and riders alike). A match opens the DM with the organizer
 * (player) or my requests in Messages (organizer).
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

/**
 * Where a ride row goes: its group chat when I'm in it (always, for a ride in Plans). Otherwise the
 * DM with the host, or my requests in Messages.
 */
export function rideHref(r: Pick<Ride, 'id' | 'isMine' | 'conversationId' | 'inGroupChat'>): string {
  if (r.inGroupChat) return rideChatPath(r.id);
  return !r.isMine && r.conversationId ? `/messages/${r.conversationId}` : MY_REQUESTS_PATH;
}

/** Where any row goes. */
export const itemHref = (item: PlanItem) => (item.kind === 'ride' ? rideHref(item.ride) : matchHref(item.match));

/** Whether the row is mine (owner / organizer): shown as "Yours". */
export const itemIsMine = (item: PlanItem) => (item.kind === 'ride' ? item.ride.isMine : item.match.isMine);

/** The next-up card's button: "Open group chat" for a ride; for a match "See requests" when mine, else "Message {name}". */
export function itemActionLabel(item: PlanItem): string {
  if (item.kind === 'ride') return item.ride.inGroupChat ? 'Open group chat' : item.ride.isMine ? 'See requests' : `Message ${ownerName(item.ride)}`;
  if (itemIsMine(item)) return 'See requests';
  return `Message ${item.match.organizer.name}`;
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
