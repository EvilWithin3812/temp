import { FEED_SORTS, FLAIRS, flairLabel, type FeedSort, type FlairId } from '@circle/shared';

/** The feed's filters live in the URL (`?sort=new&flair=food&q=kathi`) so back/forward and links keep them. */
export type FeedFlair = FlairId | 'all';

export function parseFlair(raw: string | null): FeedFlair {
  return FLAIRS.some((t) => t.id === raw) ? (raw as FlairId) : 'all';
}

/** Hot is the default, so it isn't written into the URL. */
export function parseSort(raw: string | null): FeedSort {
  return FEED_SORTS.some((s) => s === raw) ? (raw as FeedSort) : 'hot';
}

export function feedHeading(flair: FeedFlair): { title: string; sub: string } {
  if (flair === 'all') return { title: 'Campus', sub: 'Everything' };
  const label = flairLabel(flair);
  return { title: label, sub: `Showing ${label.toLowerCase()}` };
}
