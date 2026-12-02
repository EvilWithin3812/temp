import { lazy, Suspense } from 'react';
import { useParams } from 'react-router';
import { parseAdminTab } from '../features/admin/adminUrl';
import { useAdminAccess } from '../features/admin/hooks';
import { useSessionStatus } from '../features/session/hooks';
import { AppLayout } from './AppLayout';

/** The admin page's code is its own chunk: it downloads only once the API has said "admin". */
const AdminScreen = lazy(() => import('../screens/AdminScreen').then((m) => ({ default: m.AdminScreen })));

/** What any unknown address shows (the `*` route): signed out → sign-in, signed in → an empty app. */
const NotFound = () => <AppLayout withNav />;

/**
 * `/admin/*`. Never linked from anywhere in the app. Signed out, not an admin (the API answers
 * `not_found`), or an unknown sub-path: exactly the not-found screen, with no hint that a page is
 * here. While checking, nothing (like the app while the session loads).
 */
export function AdminRoute() {
  const tab = parseAdminTab(useParams()['*']);
  const status = useSessionStatus();
  const access = useAdminAccess(status === 'signed_in' && tab !== null);
  if (tab === null || status !== 'signed_in' || access === 'denied') return <NotFound />;
  if (access === 'checking') return null;
  return (
    <Suspense fallback={null}>
      <AdminScreen tab={tab} />
    </Suspense>
  );
}
