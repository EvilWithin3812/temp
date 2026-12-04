import { useEffect } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { useSessionStatus } from '../features/session/hooks';
import { saveReturnTo, takeReturnTo } from '../features/session/returnTo';
import { CreateMenu } from './create/CreateMenu';
import { CreateSheetHost } from './create/CreateSheetHost';
import { NavPill } from './nav/NavPill';

/** Signed-in area. `withNav` screens get the floating pill; detail screens don't. */
export function AppLayout({ withNav }: { withNav: boolean }) {
  const status = useSessionStatus();
  const location = useLocation();
  const navigate = useNavigate();
  // Just signed in (Microsoft brings everyone back to `/`): open the link they came for, once.
  useEffect(() => {
    if (status !== 'signed_in') return;
    const to = takeReturnTo();
    if (to && to !== `${location.pathname}${location.search}${location.hash}`) navigate(to, { replace: true });
  }, [status, location.pathname, location.search, location.hash, navigate]);
  if (status === 'loading') return null;
  if (status === 'signed_out') {
    // Remember a shared link (a post, a ride…) so it opens after sign-in instead of the feed.
    saveReturnTo(`${location.pathname}${location.search}${location.hash}`);
    return <Navigate to="/sign-in" replace />;
  }
  return (
    <>
      <Outlet />
      {withNav && (
        <>
          <CreateMenu />
          <NavPill />
        </>
      )}
      <CreateSheetHost />
    </>
  );
}

/** Sign-in route: bounce into the app if already signed in (AppLayout then opens a saved link, if any). */
export function SignedOutOnly({ children }: { children: React.ReactNode }) {
  const status = useSessionStatus();
  if (status === 'loading') return null;
  if (status === 'signed_in') return <Navigate to="/" replace />;
  return <>{children}</>;
}
