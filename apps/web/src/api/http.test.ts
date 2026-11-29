import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Me, PendingDetails } from '@circle/shared';
import { createHttpApi } from './http';
import { ApiError } from './types';

const BASE = 'https://api.example.test';
const me: Me = {
  kind: 'staff', firstName: 'Asha', fullName: 'Asha Rao', enrollment: null, course: null, year: null,
  maskedEmail: 'a••••••@bennett.edu.in', rideNameStyle: 'first',
  visibility: { photo: true, course: false, year: false, interests: false }, blockedCount: 0,
};
const details: PendingDetails = { kind: 'student', fullName: null, enrollment: 'E23BBAU0107', course: 'BBA (Hons)', year: 4 };

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function stubFetch(...responses: Array<Response | Error>) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const r of responses) {
    if (r instanceof Error) fetchMock.mockRejectedValueOnce(r);
    else fetchMock.mockResolvedValueOnce(r);
  }
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('HTTP client · auth', () => {
  it('maps GET /auth/session to getMe and getPendingDetails', async () => {
    const api = createHttpApi(BASE);
    const fetchMock = stubFetch(
      json(200, { status: 'active', me }),
      json(200, { status: 'active', me }),
      json(200, { status: 'pending', details }),
      json(200, { status: 'pending', details }),
      json(200, { status: 'signed_out' }),
      json(200, { status: 'signed_out' }),
    );
    expect(await api.auth.getMe()).toEqual(me);
    expect(await api.auth.getPendingDetails()).toBeNull();
    expect(await api.auth.getMe()).toBeNull();
    expect(await api.auth.getPendingDetails()).toEqual(details);
    expect(await api.auth.getMe()).toBeNull();
    expect(await api.auth.getPendingDetails()).toBeNull();

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${BASE}/auth/session`);
    expect(init).toMatchObject({ method: 'GET', credentials: 'include' });
  });

  it('rejects a session response that does not match the contract', async () => {
    stubFetch(json(200, { status: 'active', me: { firstName: 'x' } }));
    await expect(createHttpApi(BASE).auth.getMe()).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('redirects to the API for Microsoft sign-in', () => {
    expect(createHttpApi(BASE).auth.microsoft).toEqual({ kind: 'redirect', url: `${BASE}/auth/microsoft/start` });
  });

  it('posts confirm, sign out and sign out everywhere with the session cookie', async () => {
    const api = createHttpApi(BASE);
    const fetchMock = stubFetch(json(200, me), new Response(null, { status: 204 }), new Response(null, { status: 204 }));
    expect(await api.auth.confirmDetails({ fullName: 'Asha Rao', rideNameStyle: 'first' })).toEqual(me);
    await api.auth.signOut();
    await api.auth.signOutEverywhere();

    const calls = fetchMock.mock.calls.map(([url, init]) => [url, init?.method, init?.credentials]);
    expect(calls).toEqual([
      [`${BASE}/auth/confirm`, 'POST', 'include'],
      [`${BASE}/auth/signout`, 'POST', 'include'],
      [`${BASE}/auth/signout-all`, 'POST', 'include'],
    ]);
    expect(JSON.parse(fetchMock.mock.calls[0]![1]!.body as string)).toEqual({ fullName: 'Asha Rao', rideNameStyle: 'first' });
  });

  it('turns error bodies into ApiError', async () => {
    const api = createHttpApi(BASE);
    stubFetch(
      json(401, { error: { code: 'unauthorized', message: 'Sign in first.' } }),
      json(429, { error: { code: 'rate_limited', message: 'Slow down.' } }),
      json(500, { error: { code: 'internal', message: 'Something went wrong.' } }),
      json(403),
    );
    const err = await api.auth.signOut().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code: 'unauthorized', message: 'Sign in first.' });
    await expect(api.auth.signOutEverywhere()).rejects.toMatchObject({ code: 'rate_limited' });
    await expect(api.auth.getMe()).rejects.toMatchObject({ code: 'unavailable' });
    await expect(api.auth.signOut()).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('reports a network failure as unavailable', async () => {
    stubFetch(new TypeError('Failed to fetch'));
    await expect(createHttpApi(BASE).auth.getMe()).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('keeps every other module unavailable', async () => {
    await expect(createHttpApi(BASE).feed.list({ topic: 'all' })).rejects.toMatchObject({ code: 'unavailable' });
  });
});
