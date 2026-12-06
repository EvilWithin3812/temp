import { playersNeeded, STATS_TIME_ZONE, type Listing, type LostItem, type Match, type Ride } from '@circle/shared';
import { plural, rupees } from '../../lib/format';
import { lostSubjectLine } from '../lostfound/view';
import { isRideFull, seatCount, seatsLeftLabel } from '../explore/rideView';

/**
 * The plain one-line message that goes with a shared link. Only what the thing is, when and where:
 * never a person's name, enrollment number or email.
 */

/** Campus time: the message says when it happens at Bennett, whatever the sharer's phone is set to. */
const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: STATS_TIME_ZONE, weekday: 'short', day: 'numeric', month: 'short' });
const TIME = new Intl.DateTimeFormat('en-US', { timeZone: STATS_TIME_ZONE, hour: 'numeric', minute: '2-digit' });

/**
 * "Sat 6 Dec 5:30 PM", in campus time (IST). Always the date, never "Today" or "Tomorrow": the
 * message may be read on another day. Same day format as `dayLabel` in lib/format.ts.
 */
const when = (iso: string) => `${DAY.format(new Date(iso))} ${TIME.format(new Date(iso))}`;

/** `Cab to IGI Airport, T3 · Sat 6 Dec 5:30 PM · 2 seats left on Cirxle`. */
export function rideMessage(ride: Pick<Ride, 'direction' | 'destination' | 'departAt' | 'members' | 'seatsTotal' | 'status'>): string {
  const route = ride.direction === 'leaving' ? `Cab to ${ride.destination}` : `Cab from ${ride.destination} to campus`;
  const seats = seatCount(ride);
  return `${route} · ${when(ride.departAt)} · ${isRideFull(seats) ? 'full' : seatsLeftLabel(seats)} on Cirxle`;
}

/** `Badminton · Fri 5 Dec 7:00 PM · need 1 player on Cirxle` (or `· full`). Same rule as `needLabel`. */
export function gameMessage(match: Pick<Match, 'sport' | 'startsAt' | 'playersTotal' | 'playersIn' | 'status'>): string {
  const need = playersNeeded(match);
  const players = match.status === 'full' || need === 0 ? 'full' : `need ${plural(need, 'player')}`;
  return `${match.sport} · ${when(match.startsAt)} · ${players} on Cirxle`;
}

/** `Study lamp + extension board · ₹350 on Cirxle Buy & Sell`. Never the seller. */
export const listingMessage = (listing: Pick<Listing, 'title' | 'pricePaise'>): string =>
  `${listing.title} · ${rupees(listing.pricePaise)} on Cirxle Buy & Sell`;

/** `Lost: Black umbrella · Gym on Cirxle` / `Found: …`. Never the poster. */
export const lostMessage = (item: Pick<LostItem, 'kind' | 'what' | 'where'>): string =>
  `${lostSubjectLine({ itemKind: item.kind, what: item.what })} · ${item.where} on Cirxle`;
