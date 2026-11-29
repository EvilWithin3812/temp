import { NavLink } from 'react-router';
import { Icon, type IconName } from '../../ui';
import { cx } from '../../lib/cx';
import { useCreateFlow } from '../create/CreateFlowProvider';
import { usePlans } from '../../features/plans/hooks';
import { useDmUnread } from '../../features/messages/hooks';
import s from './NavPill.module.css';

const TABS: Array<{ to: string; label: string; icon: IconName; end?: boolean }> = [
  { to: '/', label: 'Feed', icon: 'home', end: true },
  { to: '/explore', label: 'Explore', icon: 'compass' },
  { to: '/plans', label: 'Plans', icon: 'calendar' },
  { to: '/you', label: 'You', icon: 'user' },
];

/** Floating dark pill: Feed · Explore · + · Plans · You. */
export function NavPill() {
  const { state, openMenu } = useCreateFlow();
  const menuOpen = state.status === 'menu_open';
  // Unmuted plan chats plus DMs (Buy & Sell and Sports): both live under Plans.
  const unread = (usePlans().data?.reduce((n, p) => n + (p.muted ? 0 : p.unread), 0) ?? 0) + useDmUnread();

  const tab = (t: (typeof TABS)[number]) => (
    <NavLink
      key={t.to}
      to={t.to}
      end={t.end}
      aria-label={t.to === '/plans' && unread ? `${t.label}, ${unread} unread` : t.label}
      className={cx(s.item, menuOpen && s.dim)}
    >
      <Icon name={t.icon} size={22} strokeWidth={1.7} />
      <span className={s.dot} aria-hidden="true" />
      {t.to === '/plans' && unread > 0 && <span className={s.unread} aria-hidden="true">{unread}</span>}
    </NavLink>
  );

  return (
    <div className={s.wrap}>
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
          <Icon name="plus" size={22} strokeWidth={2.2} />
        </button>
        {TABS.slice(2).map(tab)}
      </nav>
    </div>
  );
}
