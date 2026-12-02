import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, type CircleApi } from '../api';
import { createMockApi } from '../api/mock';
import { renderApp } from '../test/render';

// Records when the admin screen's module is first loaded, to prove it's a lazy chunk.
const loaded = vi.hoisted(() => vi.fn());
vi.mock('../screens/AdminScreen', async (importOriginal) => {
  loaded();
  return importOriginal();
});

/** A signed-in student who isn't an admin: the API answers every admin call with not_found. */
function nonAdminApi(): CircleApi {
  const api = createMockApi({ signedIn: true });
  const denied = () => Promise.reject(new ApiError('not_found', 'Not found.'));
  return { ...api, admin: { overview: denied, people: denied, activity: denied, system: denied } };
}

/** Render `path` and wait until the app has settled; returns the page's HTML. */
async function settledHtml(path: string, api: CircleApi): Promise<string> {
  const { container, queryClient, unmount } = renderApp({ path, api });
  await screen.findByRole('navigation', { name: 'Main' });
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  const html = container.innerHTML;
  unmount();
  return html;
}

// Order matters: the non-admin cases run before anything loads the admin module.
describe('/admin route', () => {
  it('a non-admin sees exactly the not-found screen of a wrong address, and the admin code never loads', async () => {
    const api = nonAdminApi();
    const wrongAddress = await settledHtml('/no-such-page', api);
    for (const path of ['/admin', '/admin/people', '/admin/system?range=30d']) {
      const admin = await settledHtml(path, api);
      expect(admin).toBe(wrongAddress);
      expect(admin).not.toMatch(/admin/i);
    }
    expect(loaded).not.toHaveBeenCalled();
  });

  it('signed out: off to sign-in, like any wrong address', async () => {
    const { router } = renderApp({ path: '/admin', signedIn: false });
    await screen.findByRole('heading', { level: 1 });
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(screen.queryByText(/admin/i)).not.toBeInTheDocument();
    expect(loaded).not.toHaveBeenCalled();
  });

  it('an unknown admin sub-path is not found, even for an admin', async () => {
    const api = createMockApi({ signedIn: true });
    const spy = vi.spyOn(api.admin, 'overview');
    const html = await settledHtml('/admin/export', api);
    expect(html).toBe(await settledHtml('/no-such-page', api));
    expect(spy).not.toHaveBeenCalled();
    expect(loaded).not.toHaveBeenCalled();
  });

  it('an admin gets the page, loaded on demand as its own chunk', async () => {
    renderApp({ path: '/admin' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByText('Admin')).toBeInTheDocument();
    expect(loaded).toHaveBeenCalledTimes(1);
    // The admin page has no app nav pill, and nothing in the app links to /admin.
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
  });

  it('no screen of the app links to /admin', async () => {
    for (const path of ['/', '/explore', '/plans', '/you']) {
      const { container, unmount } = renderApp({ path });
      await screen.findByRole('navigation', { name: 'Main' });
      expect(container.querySelector('a[href^="/admin"]')).toBeNull();
      unmount();
    }
  });
});
