import { createHttpApi } from './http';
import { createMockApi } from './mock';
import type { CircleApi } from './types';

export { ApiProvider, useApi } from './ApiProvider';
export * from './types';

/**
 * Picks the API implementation from the environment:
 * - mocks when VITE_USE_MOCKS=true, or when no VITE_API_URL is configured (backend not hosted yet);
 * - with VITE_API_URL and VITE_API_MODULES (e.g. `auth`), only the listed modules use HTTP and
 *   the rest use a signed-in mock, so real sign-in can be tested while the feed is still mocked;
 * - otherwise everything uses HTTP.
 */
export function createApi(env: ImportMetaEnv = import.meta.env): CircleApi {
  if (env.VITE_USE_MOCKS === 'true' || !env.VITE_API_URL) return createMockApi();
  const http = createHttpApi(env.VITE_API_URL);
  const only = env.VITE_API_MODULES?.split(',').map((m) => m.trim()).filter(Boolean);
  if (!only?.length) return http;

  const mock = createMockApi({ signedIn: true });
  const pick = <K extends keyof CircleApi>(key: K): CircleApi[K] => (only.includes(key) ? http[key] : mock[key]);
  return {
    auth: pick('auth'),
    feed: pick('feed'),
    notifications: pick('notifications'),
    rides: pick('rides'),
    market: pick('market'),
    sports: pick('sports'),
    lostFound: pick('lostFound'),
    plans: pick('plans'),
    me: pick('me'),
  };
}
