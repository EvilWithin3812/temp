import type { ComponentType } from 'react';
import { Navigate, useParams } from 'react-router';
import { Screen } from '../ui';
import { ExploreHeader } from '../features/explore/ExploreHeader';
import { LostSection } from '../features/explore/LostSection';
import { RidesSection } from '../features/explore/RidesSection';
import { parseSection, type ExploreSectionId } from '../features/explore/sections';
import { SellSection } from '../features/explore/SellSection';
import { SportsSection } from '../features/explore/SportsSection';

const SECTION_BODIES: Record<ExploreSectionId, ComponentType> = {
  rides: RidesSection,
  sell: SellSection,
  sports: SportsSection,
  lost: LostSection,
};

/** Explore: Rides · Buy & Sell · Sports · Lost & Found. The section lives in the URL. */
export function ExploreScreen() {
  const section = parseSection(useParams().section);
  if (!section) return <Navigate to="/explore" replace />;
  const Body = SECTION_BODIES[section.id];
  return (
    <Screen>
      <ExploreHeader section={section} />
      {/* Keyed so each section starts with fresh filters. */}
      <Body key={section.id} />
    </Screen>
  );
}
