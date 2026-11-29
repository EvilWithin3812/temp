import type { CreateKind } from '../../app/create/createFlow';

/** Explore's sections, in tab order. The URL (`/explore/:section`) is the source of truth. */
export const EXPLORE_SECTIONS = [
  { id: 'rides', label: 'Rides', create: 'ride', createLabel: 'New ride' },
  { id: 'sell', label: 'Buy & Sell', create: 'sell', createLabel: 'Sell something' },
  { id: 'sports', label: 'Sports', create: 'match', createLabel: 'Find players' },
  { id: 'lost', label: 'Lost & Found', create: 'lost', createLabel: 'Post item' },
] as const satisfies ReadonlyArray<{ id: string; label: string; create: CreateKind; createLabel: string }>;

export type ExploreSection = (typeof EXPLORE_SECTIONS)[number];
export type ExploreSectionId = ExploreSection['id'];

export const DEFAULT_SECTION: ExploreSectionId = 'rides';

/** No param → the default section; an unknown one → null (the screen redirects). */
export function parseSection(param: string | undefined): ExploreSection | null {
  const id = param ?? DEFAULT_SECTION;
  return EXPLORE_SECTIONS.find((s) => s.id === id) ?? null;
}

export const sectionPath = (id: ExploreSectionId) => `/explore/${id}`;
