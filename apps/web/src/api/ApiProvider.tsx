import { createContext, useContext, type ReactNode } from 'react';
import type { CircleApi } from './types';

const ApiContext = createContext<CircleApi | null>(null);

export function ApiProvider({ api, children }: { api: CircleApi; children: ReactNode }) {
  return <ApiContext.Provider value={api}>{children}</ApiContext.Provider>;
}

export function useApi(): CircleApi {
  const api = useContext(ApiContext);
  if (!api) throw new Error('useApi must be used inside <ApiProvider>');
  return api;
}
