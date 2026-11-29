import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApi, liveApiUrl, setDevUser } from './index';
import { createHttpApi, devAccounts, toApiErrorCode } from './http';

const listing = {
  id: 's1', title: 'Lamp', pricePaise: 35000, category: 'Hostel', condition: 'Good', photoLabels: [],
  seller: 'E23BBAU0107', status: 'active', createdAt: '2026-11-29T10:00:00.000Z', isMine: true,
};

function stubFetch(status: number, body: unknown) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe('createApi wiring', () => {
  it('uses the full mock by default and when mocks are forced', async () => {
    expect(liveApiUrl({})).toBeNull();
    expect(liveApiUrl({ VITE_USE_MOCKS: 'true', VITE_API_URL: '/api' })).toBeNull();
    const fetchMock = stubFetch(200, []);
    const api = createApi({});
    expect((await api.market.list()).length).toBeGreaterThan(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('with VITE_API_URL, only market, messages and sports go over HTTP', async () => {
    const fetchMock = stubFetch(200, [listing]);
    const api = createApi({ VITE_USE_MOCKS: 'false', VITE_API_URL: '/api' });
    expect(await api.market.list()).toEqual([listing]);
    expect(fetchMock).toHaveBeenCalledWith('/api/market/listings', expect.objectContaining({ method: 'GET', credentials: 'omit' }));
    fetchMock.mockClear();
    expect((await api.rides.list()).length).toBeGreaterThan(0); // still the mock
    expect(fetchMock).not.toHaveBeenCalled();
    stubFetch(200, [match]);
    expect(await api.sports.list()).toEqual([match]);
  });
});

const match = {
  id: 'm1', sport: 'Badminton', startsAt: '2026-11-29T13:30:00.000Z', playersTotal: 4, playersIn: 3, venue: 'Court 2',
  status: 'recruiting', organizer: { name: 'Aarav' }, isMine: false, myRequest: 'none', conversationId: null,
};

describe('HTTP sports', () => {
  it('lists, creates and loads my matches', async () => {
    const api = createHttpApi('/api');
    let fetchMock = stubFetch(200, [match]);
    expect(await api.sports.list()).toEqual([match]);
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/sports/matches');
    fetchMock = stubFetch(200, [match]);
    await api.sports.mine();
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/sports/mine');
    fetchMock = stubFetch(201, { ...match, isMine: true });
    const input = { sport: 'Badminton' as const, startsAt: match.startsAt, playersTotal: 4, playersAlreadyIn: 2 };
    expect((await api.sports.create(input)).isMine).toBe(true);
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'POST', body: JSON.stringify(input) });
  });

  it('requests to join and messages the organizer, returning the DM', async () => {
    const api = createHttpApi('/api');
    let fetchMock = stubFetch(200, { conversationId: 'c1' });
    expect(await api.sports.requestToJoin('m 1')).toEqual({ conversationId: 'c1' });
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/sports/matches/m%201/requests');
    fetchMock = stubFetch(200, { conversationId: 'c2' });
    expect(await api.sports.messageOrganizer('m1')).toEqual({ conversationId: 'c2' });
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/sports/matches/m1/conversation');
    stubFetch(409, { error: { code: 'conflict', message: 'Full' } });
    await expect(api.sports.requestToJoin('m1')).rejects.toMatchObject({ code: 'conflict', message: 'Full' });
  });

  it('accepts, declines and withdraws with 204 replies', async () => {
    const api = createHttpApi('/api');
    const noContent = () => {
      const f = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 204 }));
      vi.stubGlobal('fetch', f);
      return f;
    };
    let f = noContent();
    await expect(api.sports.decideRequest('r1', 'accept')).resolves.toBeUndefined();
    expect(f.mock.calls[0]).toEqual(['/api/sports/requests/r1/accept', expect.objectContaining({ method: 'POST' })]);
    f = noContent();
    await api.sports.decideRequest('r1', 'decline');
    expect(f.mock.calls[0]![0]).toBe('/api/sports/requests/r1/decline');
    f = noContent();
    await api.sports.withdrawRequest('r1');
    expect(f.mock.calls[0]![0]).toBe('/api/sports/requests/r1/withdraw');
    stubFetch(404, { error: { code: 'not_found', message: 'Gone' } });
    await expect(api.sports.withdrawRequest('r1')).rejects.toMatchObject({ code: 'not_found' });
  });

  it('rejects a match reply that leaks fields of the wrong shape', async () => {
    const api = createHttpApi('/api');
    stubFetch(200, [{ ...match, organizer: { enrollment: 'E22CSEU0451' } }]);
    await expect(api.sports.list()).rejects.toMatchObject({ code: 'unavailable' });
  });
});

describe('HTTP client', () => {
  it('sends JSON with the dev user for this tab (default E23BBAU0107)', async () => {
    const fetchMock = stubFetch(201, { id: 'd1', conversationId: 'c1', mine: true, text: 'Hi', sentAt: '2026-11-29T10:00:00.000Z' });
    const api = createHttpApi('/api/');
    await api.messages.send('c1', 'Hi');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/messages/c1/messages');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ text: 'Hi' }));
    expect(init?.headers).toMatchObject({ 'Content-Type': 'application/json', 'X-Dev-User': 'E23BBAU0107' });

    setDevUser('E24BBAU0332');
    await api.messages.send('c1', 'Hi');
    expect(fetchMock.mock.calls[1]![1]?.headers).toMatchObject({ 'X-Dev-User': 'E24BBAU0332' });
  });

  it('maps error replies to ApiError codes', async () => {
    const api = createHttpApi('/api');
    stubFetch(403, { error: { code: 'forbidden', message: 'Not yours' } });
    await expect(api.market.markSold('s1')).rejects.toMatchObject({ code: 'forbidden', message: 'Not yours' });
    stubFetch(409, { error: { code: 'conflict', message: 'Sold' } });
    await expect(api.market.messageSeller('s1')).rejects.toMatchObject({ code: 'conflict' });
    stubFetch(401, { error: { code: 'unauthorized', message: 'Who?' } });
    await expect(api.messages.list()).rejects.toMatchObject({ code: 'forbidden' });
    stubFetch(500, { nope: true });
    await expect(api.messages.list()).rejects.toMatchObject({ code: 'unavailable' });
    expect(toApiErrorCode('not_found')).toBe('not_found');
    expect(toApiErrorCode('teapot')).toBe('unavailable');
  });

  it('reports a malformed reply or a network failure as unavailable', async () => {
    const api = createHttpApi('/api');
    stubFetch(200, [{ id: 1 }]);
    await expect(api.market.list()).rejects.toMatchObject({ code: 'unavailable' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(api.messages.get('c1')).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('loads the dev accounts', async () => {
    const fetchMock = stubFetch(200, [{ enrollment: 'E23BBAU0107', name: 'Kabir' }]);
    expect(await devAccounts('/api')).toEqual([{ enrollment: 'E23BBAU0107', name: 'Kabir' }]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/dev/accounts');
  });
});
