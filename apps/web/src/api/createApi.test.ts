import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApi, liveApiUrl } from './index';

const env = (vars: Partial<ImportMetaEnv>) => ({ MODE: 'test', ...vars }) as ImportMetaEnv;

afterEach(() => vi.unstubAllGlobals());

describe('createApi', () => {
  it('uses the full mock when no API URL is set, or when mocks are forced', async () => {
    expect(liveApiUrl(env({}))).toBeNull();
    expect(liveApiUrl(env({ VITE_API_URL: '/api', VITE_USE_MOCKS: 'true' }))).toBeNull();
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const api = createApi(env({}));
    expect(api.auth.microsoft.kind).toBe('simulated');
    expect(createApi(env({ VITE_API_URL: '/api', VITE_USE_MOCKS: 'true' })).auth.microsoft.kind).toBe('simulated');
    expect((await api.market.list()).length).toBeGreaterThan(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('with an API URL, auth, market, messages, sports, rides, the whole feed, the bell and photo uploads use HTTP; only me is a signed-in mock', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('[]', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const api = createApi(env({ VITE_API_URL: '/api' }));
    expect(api.auth.microsoft).toEqual({ kind: 'redirect', url: '/api/auth/microsoft/start' });

    expect(await api.market.list()).toEqual([]);
    expect(await api.messages.list()).toEqual([]);
    expect(await api.sports.list()).toEqual([]);
    expect(await api.sports.mine()).toEqual([]);
    expect(await api.rides.list()).toEqual([]);
    expect(await api.rides.mine()).toEqual([]);
    expect(await api.feed.saved()).toEqual([]);
    expect(await api.feed.mine()).toEqual([]);
    expect(await api.feed.replies('p5', 'top')).toEqual([]);
    expect(await api.notifications.list()).toEqual([]);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/market/listings', '/api/messages', '/api/sports/matches', '/api/sports/mine', '/api/rides', '/api/rides/mine',
      '/api/feed/saved', '/api/feed/mine', '/api/feed/posts/p5/replies?sort=top', '/api/notifications',
    ]);

    fetchMock.mockClear();
    // The ticket reply here isn't a ticket, so it stops after asking: enough to show media is HTTP.
    await expect(api.media.upload(new Blob(['x']), 'post')).rejects.toMatchObject({ code: 'unavailable' });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/media/uploads']);

    fetchMock.mockClear();
    expect((await api.me.updateVisibility({ course: false })).visibility.course).toBe(false); // signed-in mock: no "sign in first"
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('with an API URL, the admin page reads the real API (never the mock admin)', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ error: { code: 'not_found' } }), { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(createApi(env({ VITE_API_URL: '/api' })).admin.system()).rejects.toMatchObject({ code: 'not_found' });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/admin/system']);
  });
});
