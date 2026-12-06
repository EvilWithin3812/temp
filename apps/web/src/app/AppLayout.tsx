import { useEffect, useRef } from 'react';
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
  const here = `${location.pathname}${location.search}${location.hash}`;
  // Signed in at some point while this layout was up: a later signed_out is a sign-out (or an
  // expired session), not a visitor arriving from a shared link.
  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (status === 'signed_in') {
      wasSignedIn.current = true;
      // Just signed in (Microsoft brings everyone back to `/`): open the link they came for, once.
      // Pushed on top of the feed, not in its place: Back then goes to the feed, never back to
      // the sign-in pages before it (which looked like being signed out).
      const to = takeReturnTo();
      if (to && to !== here) navigate(to);
    } else if (status === 'signed_out' && !wasSignedIn.current) {
      // Arrived signed out: remember the shared link (a post, a ride…) so it opens after sign-in
      // instead of the feed. After a sign-out the page isn't kept, so the next person to sign in on
      // this tab lands on the feed, not on /you or someone else's chat.
      saveReturnTo(here);
    }
  }, [status, here, navigate]);
  if (status === 'loading') return null;
  if (status === 'signed_out') return <Navigate to="/sign-in" replace />;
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
