import type { Match, Ride } from '@circle/shared';
import { clock, dayLabel } from '../../lib/format';
import { gameChatPath, gamePath } from '../explore/matchView';
import { rideChatPath, ridePath, seatsTaken } from '../explore/rideView';

/**
 * One row of the Plans list: an upcoming ride or match I host / organize or was accepted into. The
 * row opens its page (`/rides/:id`, `/games/:id`); its chat button opens its group chat. Group chats
 * live here, with their plan; Messages is one-to-one DMs only.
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

/** Seat and join requests wait in Plans → Messages, on top. */
export const MY_REQUESTS_PATH = '/plans?tab=messages';

/** Where a row goes: the ride's or game's page. */
export const itemHref = (item: PlanItem): string => (item.kind === 'ride' ? ridePath(item.ride.id) : gamePath(item.match.id));

/** The row's group chat, or null when I'm not in it (e.g. a cancelled plan). */
export function itemChatHref(item: PlanItem): string | null {
  if (item.kind === 'ride') return item.ride.inGroupChat ? rideChatPath(item.ride.id) : null;
  return item.match.inGroupChat ? gameChatPath(item.match.id) : null;
}

/** My part in it: "You host" / "You're in" for a ride, "You organize" / "You're playing" for a match. */
export function itemRole(item: PlanItem): string {
  if (item.kind === 'ride') return item.ride.isMine ? 'You host' : "You're in";
  return item.match.isMine ? 'You organize' : "You're playing";
}

/** The next-up card's button: "Open ride" / "Open game". */
export const itemActionLabel = (item: PlanItem): string => (item.kind === 'ride' ? 'Open ride' : 'Open game');

const when = (iso: string, now?: Date) => `${dayLabel(iso, now)} · ${clock(iso)}`;

export function itemTitle(item: PlanItem): string {
  return item.kind === 'ride' ? item.ride.destination : item.match.sport;
}

/** "Wed 2 Dec · 6:00 PM · 1 of 4 seats" / "Wed 2 Dec · 4:00 PM · 5 of 8". */
export function itemMeta(item: PlanItem, now?: Date): string {
  if (item.kind === 'ride') return `${when(item.startsAt, now)} · ${seatsTaken(item.ride)} of ${item.ride.seatsTotal} seats`;
  return `${when(item.startsAt, now)} · ${item.match.playersIn} of ${item.match.playersTotal}`;
}

/** A Later row's line: "Wed 2 Dec · 6:00 PM · You host". */
export const itemRowMeta = (item: PlanItem, now?: Date): string => `${when(item.startsAt, now)} · ${itemRole(item)}`;
