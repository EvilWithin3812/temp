import { Link, useNavigate, useSearchParams } from 'react-router';
import { ActivityTab } from '../features/admin/ActivityTab';
import { ADMIN_TABS, parseRange, tabHref, type AdminTab } from '../features/admin/adminUrl';
import { OverviewTab } from '../features/admin/OverviewTab';
import { PeopleTab } from '../features/admin/PeopleTab';
import { SystemTab } from '../features/admin/SystemTab';
import { BigTitle, Logo, Screen, Segmented } from '../ui';
import s from '../features/admin/Admin.module.css';

/**
 * The private admin page (`/admin`, `/admin/people`, `/admin/activity`, `/admin/system`). Lazy-loaded
 * by `app/AdminRoute`, which only renders it once the API has answered as for an admin. Read-only.
 */
export function AdminScreen({ tab }: { tab: AdminTab }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const range = parseRange(params);
  const title = ADMIN_TABS.find((t) => t.value === tab)!.label;
  return (
    <Screen nav={false}>
      <div className={s.page}>
        <header className={s.header}>
          <Link to="/" className={s.logoLink} aria-label="Back to Cirxle"><Logo /></Link>
          <span className={s.badge}>Admin</span>
        </header>
        <BigTitle>{title}</BigTitle>
        <div className={s.tabs}>
          <Segmented compact label="Admin sections" options={ADMIN_TABS} value={tab} onChange={(t) => navigate(tabHref(t, range))} />
        </div>
        {tab === 'overview' && <OverviewTab range={range} />}
        {tab === 'people' && <PeopleTab />}
        {tab === 'activity' && <ActivityTab range={range} />}
        {tab === 'system' && <SystemTab />}
      </div>
    </Screen>
  );
}
