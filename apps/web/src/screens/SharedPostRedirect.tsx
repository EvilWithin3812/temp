import { Navigate, useParams } from 'react-router';

/**
 * `/p/:postId`, a shared post link. On AWS (and locally with the real API) the API serves its
 * preview page, which sends people to `/post/:postId`; in mock-only dev, or if that page's
 * redirect lands here, the app does the same.
 */
export function SharedPostRedirect() {
  const { postId = '' } = useParams();
  return <Navigate replace to={`/post/${encodeURIComponent(postId)}`} />;
}
