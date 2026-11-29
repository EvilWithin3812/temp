import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Me, PendingDetails } from '@circle/shared';
import { setDevUser } from './devUser';
import { createHttpApi, devAccounts, toApiErrorCode } from './http';
import { ApiError } from './types';

const BASE = 'https://api.example.test';
const me: Me = {
  kind: 'staff', firstName: 'Asha', fullName: 'Asha Rao', enrollment: null, course: null, year: null,
  maskedEmail: 'a••••••@bennett.edu.in',
  visibility: { photo: true, course: false, year: false, interests: false }, blockedCount: 0,
};
const details: PendingDetails = { kind: 'student', fullName: null, enrollment: 'E23BBAU0107', course: 'BBA (Hons)', year: 4 };
const listing = {
  id: 's1', title: 'Lamp', pricePaise: 35000, category: 'Hostel', condition: 'Good', photoLabels: [],
  seller: 'E23BBAU0107', status: 'active', createdAt: '2026-11-29T10:00:00.000Z', isMine: true,
};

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

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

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
    expect(createHttpApi('/api/').auth.microsoft).toEqual({ kind: 'redirect', url: '/api/auth/microsoft/start' });
  });

  it('posts confirm, sign out and sign out everywhere with the session cookie', async () => {
    const api = createHttpApi(BASE);
    const fetchMock = stubFetch(json(200, me), new Response(null, { status: 204 }), new Response(null, { status: 204 }));
    expect(await api.auth.confirmDetails({ fullName: 'Asha Rao' })).toEqual(me);
    await api.auth.signOut();
    await api.auth.signOutEverywhere();

    const calls = fetchMock.mock.calls.map(([url, init]) => [url, init?.method, init?.credentials]);
    expect(calls).toEqual([
      [`${BASE}/auth/confirm`, 'POST', 'include'],
      [`${BASE}/auth/signout`, 'POST', 'include'],
      [`${BASE}/auth/signout-all`, 'POST', 'include'],
    ]);
    expect(JSON.parse(fetchMock.mock.calls[0]![1]!.body as string)).toEqual({ fullName: 'Asha Rao' });
  });

  it('turns error bodies into ApiError, falling back to the HTTP status', async () => {
    const api = createHttpApi(BASE);
    stubFetch(
      json(401, { error: { code: 'unauthorized', message: 'Sign in first.' } }),
      json(429, { error: { code: 'rate_limited', message: 'Slow down.' } }),
      json(500, { error: { code: 'internal', message: 'Something went wrong.' } }),
      json(403),
      json(503),
    );
    const err = await api.auth.signOut().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code: 'unauthorized', message: 'Sign in first.' });
    await expect(api.auth.signOutEverywhere()).rejects.toMatchObject({ code: 'rate_limited' });
    await expect(api.auth.getMe()).rejects.toMatchObject({ code: 'unavailable' });
    await expect(api.auth.signOut()).rejects.toMatchObject({ code: 'forbidden' });
    await expect(api.auth.signOut()).rejects.toMatchObject({ code: 'unavailable' });
    expect(toApiErrorCode('not_found', 500)).toBe('not_found');
    expect(toApiErrorCode('teapot', 418)).toBe('unavailable');
  });

  it('reports a network failure as unavailable', async () => {
    stubFetch(new TypeError('Failed to fetch'));
    await expect(createHttpApi(BASE).auth.getMe()).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('keeps modules the backend lacks unavailable', async () => {
    await expect(createHttpApi(BASE).feed.list({ topic: 'all' })).rejects.toMatchObject({ code: 'unavailable' });
  });
});

describe('HTTP client · Buy & Sell', () => {
  it('sends JSON with the session cookie, and X-Dev-User only once a dev user is picked', async () => {
    const dm = { id: 'd1', conversationId: 'c1', mine: true, text: 'Hi', sentAt: '2026-11-29T10:00:00.000Z' };
    const fetchMock = stubFetch(json(201, dm), json(201, dm));
    const api = createHttpApi('/api/');
    await api.messages.send('c1', 'Hi');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/messages/c1/messages');
    expect(init).toMatchObject({ method: 'POST', credentials: 'include', body: JSON.stringify({ text: 'Hi' }) });
    expect(init?.headers).toMatchObject({ 'Content-Type': 'application/json' });
    expect(init?.headers).not.toHaveProperty('X-Dev-User');

    setDevUser('E24BBAU0332');
    await api.messages.send('c1', 'Hi');
    expect(fetchMock.mock.calls[1]![1]?.headers).toMatchObject({ 'X-Dev-User': 'E24BBAU0332' });
  });

  it('calls the market endpoints', async () => {
    const fetchMock = stubFetch(json(200, [listing]), json(200, { ...listing, status: 'sold', soldAt: listing.createdAt }), json(200, { conversationId: 'c1' }));
    const api = createHttpApi('/api');
    expect(await api.market.list()).toEqual([listing]);
    expect((await api.market.markSold('s1')).status).toBe('sold');
    expect(await api.market.messageSeller('s1')).toEqual({ conversationId: 'c1' });
    expect(fetchMock.mock.calls.map(([u, i]) => [u, i?.method])).toEqual([
      ['/api/market/listings', 'GET'],
      ['/api/market/listings/s1/sold', 'POST'],
      ['/api/market/listings/s1/conversation', 'POST'],
    ]);
  });

  it('maps error replies to ApiError codes', async () => {
    const api = createHttpApi('/api');
    stubFetch(
      json(403, { error: { code: 'forbidden', message: 'Not yours' } }),
      json(409, { error: { code: 'conflict', message: 'Sold' } }),
      json(401, { error: { code: 'unauthorized', message: 'Who?' } }),
      json(500, { nope: true }),
    );
    await expect(api.market.markSold('s1')).rejects.toMatchObject({ code: 'forbidden', message: 'Not yours' });
    await expect(api.market.messageSeller('s1')).rejects.toMatchObject({ code: 'conflict' });
    await expect(api.messages.list()).rejects.toMatchObject({ code: 'unauthorized' });
    await expect(api.messages.list()).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('reports a malformed reply or a network failure as unavailable', async () => {
    const api = createHttpApi('/api');
    stubFetch(json(200, [{ id: 1 }]), new TypeError('Failed to fetch'));
    await expect(api.market.list()).rejects.toMatchObject({ code: 'unavailable' });
    await expect(api.messages.get('c1')).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('loads the dev accounts', async () => {
    const fetchMock = stubFetch(json(200, [{ enrollment: 'E23BBAU0107', name: 'Kabir' }]));
    expect(await devAccounts('/api')).toEqual([{ enrollment: 'E23BBAU0107', name: 'Kabir' }]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/dev/accounts');
  });
});

describe('HTTP client · Sports', () => {
  const match = {
    id: 'm1', sport: 'Badminton', startsAt: '2026-11-29T13:30:00.000Z', playersTotal: 4, playersIn: 3, venue: 'Court 2',
    status: 'recruiting', organizer: { name: 'Aarav' }, isMine: false, myRequest: 'none', conversationId: null,
  };

  it('lists, creates and loads my matches', async () => {
    const input = { sport: 'Badminton' as const, startsAt: match.startsAt, playersTotal: 4, playersAlreadyIn: 2 };
    const fetchMock = stubFetch(json(200, [match]), json(200, [match]), json(201, { ...match, isMine: true }));
    const api = createHttpApi('/api');
    expect(await api.sports.list()).toEqual([match]);
    expect(await api.sports.mine()).toEqual([match]);
    expect((await api.sports.create(input)).isMine).toBe(true);
    expect(fetchMock.mock.calls.map(([u, i]) => [u, i?.method, i?.credentials])).toEqual([
      ['/api/sports/matches', 'GET', 'include'],
      ['/api/sports/mine', 'GET', 'include'],
      ['/api/sports/matches', 'POST', 'include'],
    ]);
    expect(fetchMock.mock.calls[2]![1]?.body).toBe(JSON.stringify(input));
  });

  it('requests to join and messages the organizer, returning the DM', async () => {
    const fetchMock = stubFetch(
      json(200, { conversationId: 'c1' }),
      json(200, { conversationId: 'c2' }),
      json(409, { error: { code: 'conflict', message: 'Full' } }),
    );
    const api = createHttpApi('/api');
    expect(await api.sports.requestToJoin('m 1')).toEqual({ conversationId: 'c1' });
    expect(await api.sports.messageOrganizer('m1')).toEqual({ conversationId: 'c2' });
    await expect(api.sports.requestToJoin('m1')).rejects.toMatchObject({ code: 'conflict', message: 'Full' });
    expect(fetchMock.mock.calls.slice(0, 2).map(([u, i]) => [u, i?.method])).toEqual([
      ['/api/sports/matches/m%201/requests', 'POST'],
      ['/api/sports/matches/m1/conversation', 'POST'],
    ]);
  });

  it('accepts, declines and withdraws with 204 replies', async () => {
    const fetchMock = stubFetch(
      new Response(null, { status: 204 }),
      new Response(null, { status: 204 }),
      new Response(null, { status: 204 }),
      json(404, { error: { code: 'not_found', message: 'Gone' } }),
    );
    const api = createHttpApi('/api');
    await expect(api.sports.decideRequest('r1', 'accept')).resolves.toBeUndefined();
    await expect(api.sports.decideRequest('r1', 'decline')).resolves.toBeUndefined();
    await expect(api.sports.withdrawRequest('r1')).resolves.toBeUndefined();
    await expect(api.sports.withdrawRequest('r1')).rejects.toMatchObject({ code: 'not_found' });
    expect(fetchMock.mock.calls.slice(0, 3).map(([u, i]) => [u, i?.method])).toEqual([
      ['/api/sports/requests/r1/accept', 'POST'],
      ['/api/sports/requests/r1/decline', 'POST'],
      ['/api/sports/requests/r1/withdraw', 'POST'],
    ]);
  });

  it('rejects a match reply that does not match the contract', async () => {
    stubFetch(json(200, [{ ...match, organizer: { enrollment: 'E22CSEU0451' } }]));
    await expect(createHttpApi('/api').sports.list()).rejects.toMatchObject({ code: 'unavailable' });
  });
});
