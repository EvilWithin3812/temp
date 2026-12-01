import { FLAIRS, flairLabel, type FlairId } from '@circle/shared';

/** The feed's filters live in the URL (`?flair=food&q=kathi`) so back/forward and links keep them. */
export type FeedFlair = FlairId | 'all';

export function parseFlair(raw: string | null): FeedFlair {
  return FLAIRS.some((t) => t.id === raw) ? (raw as FlairId) : 'all';
}

export function feedHeading(flair: FeedFlair): { title: string; sub: string } {
  if (flair === 'all') return { title: 'Campus', sub: 'Everything · newest first' };
  const label = flairLabel(flair);
  return { title: label, sub: `Showing ${label.toLowerCase()}` };
}
