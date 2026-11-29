import { Link } from 'react-router';
import { useCreateFlow } from '../../app/create/CreateFlowProvider';
import { BigTitle } from '../../ui';
import { EXPLORE_SECTIONS, sectionPath, type ExploreSection } from './sections';
import s from './Explore.module.css';

/** "Explore" title, the section's create button, and the section tabs (links, so the URL is the state). */
export function ExploreHeader({ section }: { section: ExploreSection }) {
  const { pick } = useCreateFlow();
  return (
    <header className={s.header}>
      <div className={s.titleRow}>
        <BigTitle>Explore</BigTitle>
        <button type="button" className={s.create} onClick={() => pick(section.create)}>
          <span aria-hidden="true">+</span> {section.createLabel}
        </button>
      </div>
      <nav aria-label="Explore sections" className={s.tabs}>
        {EXPLORE_SECTIONS.map((t) => (
          <Link key={t.id} to={sectionPath(t.id)} replace className={s.tab} aria-current={t.id === section.id ? 'page' : undefined}>
            {t.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
