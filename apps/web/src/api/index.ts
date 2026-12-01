import { createHttpApi } from './http';
import { createMockApi } from './mock';
import type { CircleApi } from './types';

export { ApiProvider, useApi } from './ApiProvider';
export { getDevUser, setDevUser } from './devUser';
export { devAccounts, type DevAccount } from './http';
export * from './types';

type ApiEnv = Pick<ImportMetaEnv, 'VITE_USE_MOCKS' | 'VITE_API_URL'>;

/**
 * The backend URL, or null for the full mock (VITE_USE_MOCKS=true, or no VITE_API_URL: the
 * default, which Cloudflare previews rely on).
 */
export function liveApiUrl(env: ApiEnv = import.meta.env): string | null {
  if (env.VITE_USE_MOCKS === 'true' || !env.VITE_API_URL) return null;
  return env.VITE_API_URL;
}

/**
 * Full mock by default. With VITE_API_URL set, the modules the backend has (`auth`, `market`,
 * `messages`, `sports`, `rides`, `lostFound`, and the feed's posts) use HTTP and everything else
 * uses a signed-in mock. Feed replies and polls stay on the mock until their build steps; on the
 * mock they only see the mock's own posts.
 */
export function createApi(env: ApiEnv = import.meta.env): CircleApi {
  const url = liveApiUrl(env);
  if (!url) return createMockApi();
  const http = createHttpApi(url);
  const mock = createMockApi({ signedIn: true });
  const { list, get, create, setUpvote, setSaved, remove, saved, mine } = http.feed;
  return {
    ...mock,
    auth: http.auth,
    feed: { ...mock.feed, list, get, create, setUpvote, setSaved, remove, saved, mine },
    market: http.market,
    messages: http.messages,
    sports: http.sports,
    rides: http.rides,
    lostFound: http.lostFound,
  };
}
