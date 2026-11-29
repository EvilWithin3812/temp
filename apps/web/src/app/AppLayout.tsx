import { Navigate, Outlet, useLocation } from 'react-router';
import { useSessionStatus } from '../features/session/hooks';
import { CreateMenu } from './create/CreateMenu';
import { CreateSheetHost } from './create/CreateSheetHost';
import { NavPill } from './nav/NavPill';

/** Signed-in area. `withNav` screens get the floating pill; detail screens don't. */
export function AppLayout({ withNav }: { withNav: boolean }) {
  const status = useSessionStatus();
  const location = useLocation();
  if (status === 'loading') return null;
  if (status === 'signed_out') return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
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

/** Sign-in route: bounce to the feed if already signed in. */
export function SignedOutOnly({ children }: { children: React.ReactNode }) {
  const status = useSessionStatus();
  if (status === 'loading') return null;
  if (status === 'signed_in') return <Navigate to="/" replace />;
  return <>{children}</>;
}
