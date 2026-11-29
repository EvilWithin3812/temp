import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ApiProvider, type CircleApi } from '../api';
import { ToastProvider } from '../ui';
import { CreateFlowProvider } from './create/CreateFlowProvider';

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
  });
}

/** Everything a screen needs, minus the router. Tests reuse this with a mock API. */
export function Providers({ api, children, queryClient }: { api: CircleApi; children: ReactNode; queryClient?: QueryClient }) {
  const [client] = useState(() => queryClient ?? makeQueryClient());
  return (
    <ApiProvider api={api}>
      <QueryClientProvider client={client}>
        <ToastProvider>
          <CreateFlowProvider>{children}</CreateFlowProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ApiProvider>
  );
}
