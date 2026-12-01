import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createMockApi } from '../api/mock';
import type { CircleApi } from '../api';
import { makeQueryClient, Providers } from '../app/Providers';
import { routes } from '../app/routes';

interface RenderAppOptions {
  path?: string;
  signedIn?: boolean;
  api?: CircleApi;
}

/** Render the real app at `path` with a fresh mock API. */
export function renderApp({ path = '/', signedIn = true, api = createMockApi({ signedIn }) }: RenderAppOptions = {}) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const queryClient = makeQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity } });
  const user = userEvent.setup();
  const utils = render(
    <Providers api={api} queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { ...utils, user, router, api, queryClient };
}
