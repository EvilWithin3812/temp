import { Navigate, useParams } from 'react-router';
import { sharedPath } from '../features/share/shareUrl';

/**
 * `/s/:kind/:id`, a shared ride, game, listing or Lost & Found link. With the real API its preview
 * page answers first and sends people on; in mock-only dev, or if that page's redirect lands here,
 * the app goes to the same place (`sharedPath`).
 */
export function SharedLinkRedirect() {
  const { kind = '', id = '' } = useParams();
  return <Navigate replace to={sharedPath(kind, id)} />;
}
