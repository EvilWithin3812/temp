import { gamePath } from '../explore/matchView';
import { ridePath } from '../explore/rideView';

/** What can be shared with an `/s/<kind>/<id>` link (posts have their own `/p/<id>`). */
export const SHARE_KINDS = ['ride', 'game', 'sell', 'lost'] as const;
export type ShareKind = (typeof SHARE_KINDS)[number];

const isShareKind = (kind: string): kind is ShareKind => (SHARE_KINDS as readonly string[]).includes(kind);

/** The link that gets shared: `https://…/s/ride/<id>`. The API serves its preview page. */
export function shareUrl(kind: ShareKind, id: string, origin = window.location.origin): string {
  return `${origin}/s/${kind}/${encodeURIComponent(id)}`;
}

/**
 * Where a shared link lands in the app: the ride, the game, Buy & Sell (listings have no page of
 * their own) or the Lost & Found item. An unknown kind goes to the feed.
 */
export function sharedPath(kind: string, id: string): string {
  if (!isShareKind(kind)) return '/';
  switch (kind) {
    case 'ride':
      return ridePath(id);
    case 'game':
      return gamePath(id);
    case 'sell':
      return '/explore/sell';
    case 'lost':
      return `/lost/${encodeURIComponent(id)}`;
  }
}
