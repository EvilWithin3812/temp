import { createHttpApi } from './http';
import { createMockApi } from './mock';
import type { CircleApi } from './types';

export { ApiProvider, useApi } from './ApiProvider';
export * from './types';

/** Mocks are on when VITE_USE_MOCKS=true, or when no API URL is configured (backend not hosted yet). */
export function createApi(env: ImportMetaEnv = import.meta.env): CircleApi {
  const useMocks = env.VITE_USE_MOCKS === 'true' || !env.VITE_API_URL;
  return useMocks ? createMockApi() : createHttpApi(env.VITE_API_URL ?? '');
}
