import { NavLink } from 'react-router';
import { Icon, type IconName } from '../../ui';
import { cx } from '../../lib/cx';
import { useCreateFlow } from '../create/CreateFlowProvider';
import { useMessagesUnread } from '../../features/messages/inbox';
import s from './NavPill.module.css';
import { useCompactOnScroll } from './useCompactOnScroll';

const TABS: Array<{ to: string; label: string; icon: IconName; end?: boolean }> = [
  { to: '/', label: 'Feed', icon: 'home', end: true },
  { to: '/explore', label: 'Explore', icon: 'compass' },
  { to: '/plans', label: 'Plans', icon: 'calendar' },
  { to: '/you', label: 'You', icon: 'user' },
];

/** Floating dark pill: Feed · Explore · + · Plans · You. Labels when expanded; shrinks while scrolling down. */
export function NavPill() {
  const { state, openMenu } = useCreateFlow();
  const menuOpen = state.status === 'menu_open';
  // Unread DMs (Buy & Sell, Sports, Rides) and ride group chats: they live under Plans → Messages.
  const unread = useMessagesUnread();
  const size = useCompactOnScroll();
  const compact = size === 'compact' && !menuOpen;

  const tab = (t: (typeof TABS)[number]) => (
    <NavLink
      key={t.to}
      to={t.to}
      end={t.end}
      aria-label={t.to === '/plans' && unread ? `${t.label}, ${unread} unread` : t.label}
      className={cx(s.item, menuOpen && s.dim)}
    >
      <Icon name={t.icon} size={20} strokeWidth={1.5} />
      <span className={s.label} aria-hidden="true">{t.label}</span>
      {t.to === '/plans' && unread > 0 && <span className={s.unread} aria-hidden="true">{unread}</span>}
    </NavLink>
  );

  return (
    <div className={cx(s.wrap, compact && s.compact)} data-size={compact ? 'compact' : 'expanded'}>
      <nav className={s.pill} aria-label="Main">
        {TABS.slice(0, 2).map(tab)}
        <button
          type="button"
          className={s.plus}
          aria-label={menuOpen ? 'Close create menu' : 'Create'}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={openMenu}
        >
          <Icon name="plus" size={17} strokeWidth={1.9} />
        </button>
        {TABS.slice(2).map(tab)}
      </nav>
    </div>
  );
}
