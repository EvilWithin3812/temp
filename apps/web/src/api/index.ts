import { createHttpApi } from './http';
import { createMockApi } from './mock';
import type { CircleApi } from './types';

export { ApiProvider, useApi } from './ApiProvider';
export { DEFAULT_DEV_USER, getDevUser, setDevUser } from './devUser';
export { devAccounts, type DevAccount } from './http';
export * from './types';

type ApiEnv = Pick<ImportMetaEnv, 'VITE_USE_MOCKS' | 'VITE_API_URL'>;

/**
 * The backend URL Buy & Sell talks to, or null for the full mock (VITE_USE_MOCKS=true, or no
 * VITE_API_URL: the default, which Cloudflare previews rely on).
 */
export function liveApiUrl(env: ApiEnv = import.meta.env): string | null {
  if (env.VITE_USE_MOCKS === 'true' || !env.VITE_API_URL) return null;
  return env.VITE_API_URL;
}

/**
 * Full mock by default. With VITE_API_URL set, `market`, `messages` and `sports` (the backend
 * modules so far) use the real API and everything else stays on the mock.
 */
export function createApi(env: ApiEnv = import.meta.env): CircleApi {
  const mock = createMockApi();
  const url = liveApiUrl(env);
  if (!url) return mock;
  const http = createHttpApi(url);
  return { ...mock, market: http.market, messages: http.messages, sports: http.sports };
}
