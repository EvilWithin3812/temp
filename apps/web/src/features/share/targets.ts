import type { Listing, LostItem, Match, Ride } from '@circle/shared';
import { gameMessage, listingMessage, lostMessage, rideMessage } from './messages';
import type { ShareTarget } from './shareLink';
import { shareUrl } from './shareUrl';

/**
 * What to share for each kind, or null when sharing makes no sense. The same rule as the link's
 * preview (the API's `linkPreview`, decision 43), so a shared link never says "no longer available"
 * right away: a ride still taking riders that hasn't left, a game still recruiting that hasn't
 * started, a listing for sale, and an open Lost & Found item.
 */
const notYet = (iso: string) => new Date(iso).getTime() > Date.now();

export const rideShare = (ride: Ride): ShareTarget | null =>
  ride.status === 'open' && notYet(ride.departAt) ? { text: rideMessage(ride), url: shareUrl('ride', ride.id) } : null;

export const gameShare = (match: Match): ShareTarget | null =>
  match.status === 'recruiting' && notYet(match.startsAt) ? { text: gameMessage(match), url: shareUrl('game', match.id) } : null;

export const listingShare = (listing: Listing): ShareTarget | null =>
  listing.status === 'active' ? { text: listingMessage(listing), url: shareUrl('sell', listing.id) } : null;

export const lostShare = (item: LostItem): ShareTarget | null =>
  item.status === 'open' ? { text: lostMessage(item), url: shareUrl('lost', item.id) } : null;
