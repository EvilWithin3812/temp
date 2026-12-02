import { createHttpApi } from './http';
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
 * Full mock by default. With VITE_API_URL set, everything is HTTP: nothing in live mode comes from
 * the mock. The mock (fake people, posts, sample media) is loaded only when it's used.
 */
export async function createApi(env: ApiEnv = import.meta.env): Promise<CircleApi> {
  const url = liveApiUrl(env);
  if (url) return createHttpApi(url);
  const { createMockApi } = await import('./mock');
  return createMockApi();
}

/**
 * The app's API (main.tsx). Reads the build settings directly, so a live build (VITE_API_URL set)
 * folds this to the HTTP client and drops `createApi` and the whole mock: no mock code or data
 * ships to students.
 */
export function appApi(): Promise<CircleApi> {
  if (import.meta.env.VITE_API_URL && import.meta.env.VITE_USE_MOCKS !== 'true') {
    return Promise.resolve(createHttpApi(import.meta.env.VITE_API_URL));
  }
  return createApi();
}
