import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Me, PendingDetails } from '@circle/shared';
import { setDevUser } from './devUser';
import { createHttpApi, devAccounts, toApiErrorCode } from './http';
import { ApiError } from './types';

const BASE = 'https://api.example.test';
const me: Me = {
  kind: 'staff', firstName: 'Asha', fullName: 'Asha Rao', enrollment: null, course: null, year: null,
  maskedEmail: 'a••••••@bennett.edu.in',
  visibility: { course: false, year: false, interests: false },
};
const details: PendingDetails = { kind: 'student', fullName: null, enrollment: 'E23BBAU0107', course: 'BBA (Hons)', year: 4 };
const listing = {
  id: 's1', title: 'Lamp', pricePaise: 35000, category: 'Hostel', condition: 'Good', photoLabels: [], photoUrls: [],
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

});

describe('HTTP client · me', () => {
  it('updates visibility with PUT /me/visibility and returns the updated account', async () => {
    const updated = { ...me, visibility: { ...me.visibility, interests: true } };
    const fetchMock = stubFetch(json(200, updated), json(200, { firstName: 'x' }));
    const api = createHttpApi(BASE);
    expect(await api.me.updateVisibility({ interests: true })).toEqual(updated);
    await expect(api.me.updateVisibility({ interests: true })).rejects.toMatchObject({ code: 'unavailable' }); // not a Me
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${BASE}/me/visibility`);
    expect(init).toMatchObject({ method: 'PUT', credentials: 'include', body: '{"interests":true}' });
  });

  it('reads and updates the notification settings', async () => {
    const all = { replies: true, upvotes: true, polls: true, messages: true, plans: true, lostFound: true };
    const fetchMock = stubFetch(json(200, all), json(200, { ...all, upvotes: false }), json(200, { replies: true }));
    const api = createHttpApi(BASE);
    expect(await api.me.notificationSettings()).toEqual(all);
    expect(await api.me.updateNotificationSettings({ upvotes: false })).toEqual({ ...all, upvotes: false });
    await expect(api.me.notificationSettings()).rejects.toMatchObject({ code: 'unavailable' }); // missing switches
    expect(fetchMock.mock.calls.map(([u, i]) => [u, i?.method, i?.body])).toEqual([
      [`${BASE}/me/notification-settings`, 'GET', undefined],
      [`${BASE}/me/notification-settings`, 'PUT', '{"upvotes":false}'],
      [`${BASE}/me/notification-settings`, 'GET', undefined],
    ]);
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
    status: 'recruiting', organizer: { name: 'Aarav' }, members: [{ name: 'Aarav', isOrganizer: true, isMe: false }], guests: 2,
    isMine: false, myRequest: 'none', conversationId: null, inGroupChat: false,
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

describe('HTTP client · Rides', () => {
  const ride = {
    id: 'ride1', direction: 'leaving', destination: 'IGI Airport, T3', departAt: '2026-12-01T00:00:00.000Z', seatsTotal: 4,
    members: [{ name: 'Aarav', isOrganizer: true, isMe: false }], status: 'open', isMine: false, myRequest: 'none', conversationId: null,
    inGroupChat: false,
  };

  it('lists, loads, creates and loads my rides', async () => {
    const input = { direction: 'leaving' as const, destination: 'Pari Chowk', departAt: ride.departAt, seatsTotal: 3 };
    const fetchMock = stubFetch(json(200, [ride]), json(200, ride), json(201, { ...ride, isMine: true }), json(200, [ride]));
    const api = createHttpApi('/api');
    expect(await api.rides.list()).toEqual([ride]);
    expect(await api.rides.get('ride 1')).toEqual(ride);
    expect((await api.rides.create(input)).isMine).toBe(true);
    expect(await api.rides.mine()).toEqual([ride]);
    expect(fetchMock.mock.calls.map(([u, i]) => [u, i?.method, i?.credentials])).toEqual([
      ['/api/rides', 'GET', 'include'],
      ['/api/rides/ride%201', 'GET', 'include'],
      ['/api/rides', 'POST', 'include'],
      ['/api/rides/mine', 'GET', 'include'],
    ]);
    expect(fetchMock.mock.calls[2]![1]?.body).toBe(JSON.stringify(input));
  });

  it('asks for a seat, returning the DM; a full ride is a conflict', async () => {
    const fetchMock = stubFetch(json(200, { conversationId: 'c1' }), json(409, { error: { code: 'conflict', message: 'Full' } }));
    const api = createHttpApi('/api');
    expect(await api.rides.requestSeat('ride1')).toEqual({ conversationId: 'c1' });
    await expect(api.rides.requestSeat('ride4')).rejects.toMatchObject({ code: 'conflict', message: 'Full' });
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/rides/ride1/requests');
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('POST');
  });

  it('accepts, declines and withdraws with 204 replies', async () => {
    const fetchMock = stubFetch(
      new Response(null, { status: 204 }),
      new Response(null, { status: 204 }),
      new Response(null, { status: 204 }),
      json(404, { error: { code: 'not_found', message: 'Gone' } }),
    );
    const api = createHttpApi('/api');
    await expect(api.rides.decideRequest('r1', 'accept')).resolves.toBeUndefined();
    await expect(api.rides.decideRequest('r1', 'decline')).resolves.toBeUndefined();
    await expect(api.rides.withdrawRequest('r1')).resolves.toBeUndefined();
    await expect(api.rides.withdrawRequest('r1')).rejects.toMatchObject({ code: 'not_found' });
    expect(fetchMock.mock.calls.slice(0, 3).map(([u, i]) => [u, i?.method])).toEqual([
      ['/api/rides/requests/r1/accept', 'POST'],
      ['/api/rides/requests/r1/decline', 'POST'],
      ['/api/rides/requests/r1/withdraw', 'POST'],
    ]);
  });

  it('leaves a ride with a 204; not in it (or departed) is a conflict', async () => {
    const fetchMock = stubFetch(
      new Response(null, { status: 204 }),
      json(409, { error: { code: 'conflict', message: "You're not in this ride." } }),
    );
    const api = createHttpApi('/api');
    await expect(api.rides.leave('ride 1')).resolves.toBeUndefined();
    await expect(api.rides.leave('ride1')).rejects.toMatchObject({ code: 'conflict' });
    expect(fetchMock.mock.calls.map(([u, i]) => [u, i?.method, i?.credentials])).toEqual([
      ['/api/rides/ride%201/leave', 'POST', 'include'],
      ['/api/rides/ride1/leave', 'POST', 'include'],
    ]);
  });

  it('removes a rider with a 204; anyone but the host gets not_found', async () => {
    const fetchMock = stubFetch(new Response(null, { status: 204 }), json(404, { error: { code: 'not_found', message: 'Gone' } }));
    const api = createHttpApi('/api');
    await expect(api.rides.removeRider('sr 1')).resolves.toBeUndefined();
    await expect(api.rides.removeRider('sr1')).rejects.toMatchObject({ code: 'not_found' });
    expect(fetchMock.mock.calls.map(([u, i]) => [u, i?.method])).toEqual([
      ['/api/rides/requests/sr%201/remove', 'POST'],
      ['/api/rides/requests/sr1/remove', 'POST'],
    ]);
  });

  it('reads and writes a group chat; a closed chat is a conflict', async () => {
    const line = { id: 'm1', rideId: 'ride1', kind: 'text', from: 'Aarav', mine: false, text: 'On my way', sentAt: '2026-12-01T00:00:00.000Z' };
    const chat = {
      rideId: 'ride1',
      ride: { direction: 'leaving', destination: 'IGI Airport, T3', departAt: '2026-12-01T00:00:00.000Z', seatsTotal: 4, seatsTaken: 2, status: 'open' },
      members: [{ name: 'Aarav', isOrganizer: true, isMe: false }, { name: 'Kabir', isOrganizer: false, isMe: true }],
      amHost: false, lastMessage: line, unread: 1, updatedAt: line.sentAt, canSend: true,
    };
    const fetchMock = stubFetch(
      json(200, [chat]), json(200, chat), json(200, [line]), json(201, { ...line, id: 'm2', mine: true, text: 'Same' }),
      json(409, { error: { code: 'conflict', message: 'Read-only' } }),
    );
    const api = createHttpApi('/api');
    expect(await api.rides.chats()).toEqual([chat]);
    expect(await api.rides.chat('ride 1')).toEqual(chat);
    expect(await api.rides.chatMessages('ride1')).toEqual([line]);
    expect((await api.rides.sendChat('ride1', 'Same')).mine).toBe(true);
    await expect(api.rides.sendChat('ride1', 'Late')).rejects.toMatchObject({ code: 'conflict' });
    expect(fetchMock.mock.calls.map(([u, i]) => [u, i?.method])).toEqual([
      ['/api/rides/chats', 'GET'],
      ['/api/rides/ride%201/chat', 'GET'],
      ['/api/rides/ride1/chat/messages', 'GET'],
      ['/api/rides/ride1/chat/messages', 'POST'],
      ['/api/rides/ride1/chat/messages', 'POST'],
    ]);
    expect(fetchMock.mock.calls[3]![1]?.body).toBe(JSON.stringify({ text: 'Same' }));
  });

  it('rejects a group chat line it does not understand', async () => {
    stubFetch(json(200, [{ id: 'm1', rideId: 'r', kind: 'kicked', from: 'Aarav', mine: false, text: null, sentAt: 'now' }]));
    await expect(createHttpApi('/api').rides.chatMessages('r')).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('rejects a ride that leaks more than a first name', async () => {
    stubFetch(json(200, [{ ...ride, members: [{ displayName: 'Aarav', course: 'CSE', isOrganizer: true }] }]));
    await expect(createHttpApi('/api').rides.list()).rejects.toMatchObject({ code: 'unavailable' });
  });
});

describe('HTTP client · lost & found', () => {
  const item = {
    id: 'l1', kind: 'found', what: 'Ring', where: 'Gym', when: '2026-11-29T10:00:00.000Z', photoUrls: [],
    author: { kind: 'anonymous' }, status: 'open', createdAt: '2026-11-29T10:00:00.000Z', isMine: true, conversationId: null,
  };

  it('posts the item with its photo ids in one request (no separate photo upload)', async () => {
    setDevUser('E23BBAU0107');
    const api = createHttpApi(BASE);
    const photoUrl = '/media/0b9f3c2e-4a1d-4c55-9f0e-1d2c3b4a5f60.jpg';
    const fetchMock = stubFetch(json(201, { ...item, photoUrls: [photoUrl] }));
    const photoIds = ['0b9f3c2e-4a1d-4c55-9f0e-1d2c3b4a5f60'];
    const input = { kind: 'found', what: 'Ring', where: 'Gym', when: item.when, anonymous: true, photoIds } as const;
    expect(await api.lostFound.create(input)).toMatchObject({ id: 'l1', photoUrls: [photoUrl] });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${BASE}/lost/items`);
    expect(init).toMatchObject({ method: 'POST', credentials: 'include', body: JSON.stringify(input) });
    expect(init?.headers).toMatchObject({ 'X-Dev-User': 'E23BBAU0107' });
    expect('photoUrl' in api.lostFound).toBe(false);
  });

  it('sends the check answer when replying, and maps errors', async () => {
    const api = createHttpApi(BASE);
    const fetchMock = stubFetch(json(200, { conversationId: 'c1' }), json(400, { error: { code: 'invalid', message: 'Answer the check question first' } }));
    expect(await api.lostFound.contact('l1', 'Engraved A')).toEqual({ conversationId: 'c1' });
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'POST', body: JSON.stringify({ answer: 'Engraved A' }) });
    await expect(api.lostFound.contact('l1')).rejects.toMatchObject({ code: 'invalid', message: 'Answer the check question first' });
  });
});

describe('HTTP client · feed posts', () => {
  const post = {
    id: 'p1', flair: 'food', text: 'Kathi or canteen?', createdAt: '2026-12-01T10:00:00.000Z', author: { kind: 'anonymous' },
    replyCount: 0, upvotes: 3, upvotedByMe: false, savedByMe: false, isMine: true,
  };

  it('lists a page with sort, flair, q and cursor, leaving out the defaults', async () => {
    const page = { posts: [post], nextCursor: 'c2', asOf: '2026-12-01T12:00:00.000Z' };
    const fetchMock = stubFetch(json(200, page), json(200, page));
    const api = createHttpApi('/api');
    expect(await api.feed.list({ sort: 'hot', flair: 'all' })).toEqual(page);
    await api.feed.list({ sort: 'new', flair: 'food', q: 'kathi roll' }, 'c1');
    expect(fetchMock.mock.calls.map(([u, i]) => [u, i?.method])).toEqual([
      ['/api/feed/posts?sort=hot', 'GET'],
      ['/api/feed/posts?sort=new&flair=food&q=kathi+roll&cursor=c1', 'GET'],
    ]);
  });

  it('gets, creates and deletes a post', async () => {
    const input = { flair: 'food' as const, text: 'Kathi or canteen?', anonymous: true };
    const fetchMock = stubFetch(json(200, post), json(201, post), new Response(null, { status: 204 }));
    const api = createHttpApi('/api');
    expect(await api.feed.get('p 1')).toEqual(post);
    expect(await api.feed.create(input)).toEqual(post);
    await expect(api.feed.remove('p1')).resolves.toBeUndefined();
    expect(fetchMock.mock.calls.map(([u, i]) => [u, i?.method, i?.credentials])).toEqual([
      ['/api/feed/posts/p%201', 'GET', 'include'],
      ['/api/feed/posts', 'POST', 'include'],
      ['/api/feed/posts/p1', 'DELETE', 'include'],
    ]);
    expect(fetchMock.mock.calls[1]![1]?.body).toBe(JSON.stringify(input));
  });

  it('sets upvote and save with PUT (on) and DELETE (off)', async () => {
    const fetchMock = stubFetch(json(200, post), json(200, post), json(200, post), json(200, post));
    const api = createHttpApi('/api');
    await api.feed.setUpvote('p1', true);
    await api.feed.setUpvote('p1', false);
    await api.feed.setSaved('p1', true);
    await api.feed.setSaved('p1', false);
    expect(fetchMock.mock.calls.map(([u, i]) => [u, i?.method])).toEqual([
      ['/api/feed/posts/p1/upvote', 'PUT'],
      ['/api/feed/posts/p1/upvote', 'DELETE'],
      ['/api/feed/posts/p1/save', 'PUT'],
      ['/api/feed/posts/p1/save', 'DELETE'],
    ]);
  });

  it('loads Saved and my posts', async () => {
    const fetchMock = stubFetch(json(200, [post]), json(200, []));
    const api = createHttpApi('/api');
    expect(await api.feed.saved()).toEqual([post]);
    expect(await api.feed.mine()).toEqual([]);
    expect(fetchMock.mock.calls.map(([u]) => u)).toEqual(['/api/feed/saved', '/api/feed/mine']);
  });

  it('asks for the new-posts count since a time, with the flair unless it is all', async () => {
    const fetchMock = stubFetch(json(200, { count: 3 }), json(200, { count: 0 }), json(200, { count: -1 }));
    const api = createHttpApi('/api');
    expect(await api.feed.newCount({ flair: 'all' }, '2026-12-01T10:00:00.000Z')).toBe(3);
    expect(await api.feed.newCount({ flair: 'food' }, '2026-12-01T10:00:00.000Z')).toBe(0);
    await expect(api.feed.newCount({ flair: 'all' }, '2026-12-01T10:00:00.000Z')).rejects.toMatchObject({ code: 'unavailable' });
    expect(fetchMock.mock.calls.map(([u, i]) => [u, i?.method])).toEqual([
      ['/api/feed/posts/new-count?since=2026-12-01T10%3A00%3A00.000Z', 'GET'],
      ['/api/feed/posts/new-count?since=2026-12-01T10%3A00%3A00.000Z&flair=food', 'GET'],
      ['/api/feed/posts/new-count?since=2026-12-01T10%3A00%3A00.000Z', 'GET'],
    ]);
  });

  it("passes on the server's rate-limit message, and rejects a post without savedByMe", async () => {
    const api = createHttpApi('/api');
    const { savedByMe: _, ...oldPost } = post;
    stubFetch(json(429, { error: { code: 'rate_limited', message: 'Slow down a bit, try again in 12 minutes.' } }), json(200, oldPost));
    await expect(api.feed.create({ flair: 'meme', text: 'x', anonymous: true })).rejects.toMatchObject({
      code: 'rate_limited', message: 'Slow down a bit, try again in 12 minutes.',
    });
    await expect(api.feed.get('p1')).rejects.toMatchObject({ code: 'unavailable' });
  });
});

describe('HTTP client · notifications', () => {
  it('lists the bell and marks it all read', async () => {
    const item = {
      id: 'n1', kind: 'reply_to_post', title: 'New reply on your post', body: 'Kathi or canteen?', href: '/post/p1',
      createdAt: '2026-12-01T10:00:00.000Z', read: false,
    };
    const fetchMock = stubFetch(json(200, [item]), new Response(null, { status: 204 }), json(200, [{ ...item, kind: 'upvote' }]));
    const api = createHttpApi('/api');
    expect(await api.notifications.list()).toEqual([item]);
    await expect(api.notifications.markAllRead()).resolves.toBeUndefined();
    await expect(api.notifications.list()).rejects.toMatchObject({ code: 'unavailable' }); // unknown kind
    expect(fetchMock.mock.calls.map(([u, i]) => [u, i?.method, i?.credentials])).toEqual([
      ['/api/notifications', 'GET', 'include'],
      ['/api/notifications/read', 'POST', 'include'],
      ['/api/notifications', 'GET', 'include'],
    ]);
  });
});

describe('HTTP client · replies and polls', () => {
  const reply = {
    id: 'r1', parentId: null, replyingTo: null, text: 'Same here', createdAt: '2026-12-01T10:00:00.000Z',
    author: { kind: 'anonymous' }, isOp: false, deleted: false, upvotes: 0, upvotedByMe: false, isMine: true,
  };
  const child = { ...reply, id: 'r2', parentId: 'r1', replyingTo: { author: { kind: 'anonymous' }, isOp: true } };
  const post = {
    id: 'p1', flair: 'food', text: 'Kathi or canteen?', createdAt: '2026-12-01T10:00:00.000Z', author: { kind: 'anonymous' },
    poll: { status: 'closed', options: [{ id: 'o1', label: 'Kathi', votes: 3 }], myOptionId: null, totalVotes: 3, endsAt: '2026-12-02T10:00:00.000Z' },
    replyCount: 0, upvotes: 3, upvotedByMe: false, savedByMe: false, isMine: false,
  };

  it('lists replies with the sort, replies to a reply, and deletes my reply', async () => {
    const input = { replyToId: 'r1', text: 'Same here', anonymous: true };
    const fetchMock = stubFetch(json(200, [reply, child]), json(201, child), new Response(null, { status: 204 }));
    const api = createHttpApi('/api');
    expect(await api.feed.replies('p 1', 'newest')).toEqual([reply, child]);
    expect(await api.feed.reply('p1', input)).toEqual(child);
    await expect(api.feed.removeReply('p1', 'r2')).resolves.toBeUndefined();
    expect(fetchMock.mock.calls.map(([u, i]) => [u, i?.method, i?.credentials])).toEqual([
      ['/api/feed/posts/p%201/replies?sort=newest', 'GET', 'include'],
      ['/api/feed/posts/p1/replies', 'POST', 'include'],
      ['/api/feed/posts/p1/replies/r2', 'DELETE', 'include'],
    ]);
    expect(fetchMock.mock.calls[1]![1]?.body).toBe(JSON.stringify(input));
  });

  it('sets a reply upvote with PUT (on) and DELETE (off)', async () => {
    const fetchMock = stubFetch(json(200, { ...reply, upvotes: 1, upvotedByMe: true }), json(200, reply));
    const api = createHttpApi('/api');
    expect((await api.feed.setReplyUpvote('p1', 'r1', true)).upvotedByMe).toBe(true);
    await api.feed.setReplyUpvote('p1', 'r1', false);
    expect(fetchMock.mock.calls.map(([u, i]) => [u, i?.method])).toEqual([
      ['/api/feed/posts/p1/replies/r1/upvote', 'PUT'],
      ['/api/feed/posts/p1/replies/r1/upvote', 'DELETE'],
    ]);
  });

  it('votes with the option id, and passes on a closed poll as a conflict', async () => {
    const fetchMock = stubFetch(json(200, post), json(409, { error: { code: 'conflict', message: 'This poll has closed.' } }));
    const api = createHttpApi('/api');
    expect(await api.feed.vote('p1', 'o1')).toEqual(post);
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/feed/posts/p1/vote');
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'POST', body: JSON.stringify({ optionId: 'o1' }) });
    await expect(api.feed.vote('p1', 'o1')).rejects.toMatchObject({ code: 'conflict', message: 'This poll has closed.' });
  });

  it('rejects a reply without the new fields', async () => {
    const { isMine: _, ...oldReply } = reply;
    stubFetch(json(200, [oldReply]));
    await expect(createHttpApi('/api').feed.replies('p1', 'top')).rejects.toMatchObject({ code: 'unavailable' });
  });
});

describe('HTTP client · media', () => {
  const MEDIA_ID = '0b9f3c2e-4a1d-4c55-9f0e-1d2c3b4a5f60';
  const ticket = (uploadUrl: string) => ({
    mediaId: MEDIA_ID, uploadUrl, headers: { 'Content-Type': 'image/jpeg', 'x-amz-meta-purpose': 'post' }, expiresAt: '2026-12-02T10:15:00.000Z',
  });
  const ready = { mediaId: MEDIA_ID, kind: 'photo', url: `/media/${MEDIA_ID}.jpg`, width: 1600, height: 1200 };

  /** A stand-in XHR: records the PUT and answers with `status`, reporting progress first. */
  function stubXhr(log: string[], status = 200, responseText = '') {
    const sent: Array<{ url: string; headers: Record<string, string>; body: unknown; withCredentials: boolean }> = [];
    class FakeXhr {
      upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      status = 0;
      responseText = '';
      withCredentials = false;
      private url = '';
      private headers: Record<string, string> = {};
      open(method: string, url: string) { this.url = url; log.push(`${method} ${url}`); }
      setRequestHeader(name: string, value: string) { this.headers[name] = value; }
      send(body: unknown) {
        sent.push({ url: this.url, headers: this.headers, body, withCredentials: this.withCredentials });
        queueMicrotask(() => {
          this.upload.onprogress?.({ lengthComputable: true, loaded: 2, total: 4 });
          this.status = status;
          this.responseText = responseText;
          this.onload?.();
        });
      }
    }
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    return sent;
  }

  it('asks for a ticket, PUTs the file with exactly its headers, then completes, in that order', async () => {
    setDevUser('E23BBAU0107');
    const log: string[] = [];
    const fetchMock = stubFetch();
    const responses = [json(201, ticket('https://bucket.s3.example/u/abc?sig=1')), json(200, ready)];
    fetchMock.mockImplementation(async (url, init) => {
      log.push(`${init?.method} ${String(url)}`);
      return responses.shift()!;
    });
    const sent = stubXhr(log);
    const file = new Blob([new Uint8Array(1234)], { type: 'image/jpeg' });
    const progress: number[] = [];

    expect(await createHttpApi(BASE).media.upload(file, 'post', (f) => progress.push(f))).toEqual(ready);
    expect(log).toEqual([
      `POST ${BASE}/media/uploads`,
      'PUT https://bucket.s3.example/u/abc?sig=1',
      `POST ${BASE}/media/${MEDIA_ID}/complete`,
    ]);
    expect(JSON.parse(fetchMock.mock.calls[0]![1]!.body as string)).toEqual({ kind: 'photo', contentType: 'image/jpeg', bytes: 1234, purpose: 'post' });
    // Only the ticket's headers: no cookies, no X-Dev-User on the storage link.
    expect(sent).toEqual([{ url: 'https://bucket.s3.example/u/abc?sig=1', headers: ticket('').headers, body: file, withCredentials: false }]);
    expect(progress).toEqual([0.5]);
  });

  it('resolves a local upload link against the API, and reports a failed PUT', async () => {
    const log: string[] = [];
    stubFetch(json(201, ticket('/api/media/local-upload/abc')));
    const sent = stubXhr(log, 413, JSON.stringify({ error: { code: 'invalid', message: 'That photo is too large.' } }));
    await expect(createHttpApi('/api').media.upload(new Blob(['x']), 'listing')).rejects.toMatchObject({ code: 'invalid', message: 'That photo is too large.' });
    expect(sent[0]!.url).toBe(`${window.location.origin}/api/media/local-upload/abc`);

    stubFetch(json(201, ticket('https://bucket.s3.example/u/abc')));
    stubXhr([], 403, '<Error>Expired</Error>');
    await expect(createHttpApi(BASE).media.upload(new Blob(['x']), 'post')).rejects.toMatchObject({ code: 'forbidden', message: "Couldn't upload the photo. Try again." });
  });

  it('uploads the phone-made MP4 as a video, for posts only', async () => {
    const videoReady = { mediaId: MEDIA_ID, kind: 'video', url: `/media/${MEDIA_ID}.mp4`, width: 1280, height: 720, durationSec: 42.5 };
    const fetchMock = stubFetch(json(201, ticket('https://bucket.s3.example/u/v?sig=1')), json(200, videoReady));
    const sent = stubXhr([]);
    const file = new Blob([new Uint8Array(4321)], { type: 'video/mp4' });

    expect(await createHttpApi(BASE).media.upload(file, 'post')).toEqual(videoReady);
    expect(JSON.parse(fetchMock.mock.calls[0]![1]!.body as string)).toEqual({ kind: 'video', contentType: 'video/mp4', bytes: 4321, purpose: 'post' });
    expect(sent[0]!.body).toBe(file);

    fetchMock.mockClear();
    await expect(createHttpApi(BASE).media.upload(file, 'listing')).rejects.toMatchObject({ code: 'invalid' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('names the video when its PUT fails', async () => {
    stubFetch(json(201, ticket('https://bucket.s3.example/u/v')));
    stubXhr([], 403, '<Error>Expired</Error>');
    await expect(createHttpApi(BASE).media.upload(new Blob(['x'], { type: 'video/mp4' }), 'post'))
      .rejects.toMatchObject({ code: 'forbidden', message: "Couldn't upload the video. Try again." });
  });

  it('surfaces the daily photo limit from the ticket request', async () => {
    stubFetch(json(429, { error: { code: 'rate_limited', message: 'Slow down a bit, try again in 60 minutes.' } }));
    await expect(createHttpApi(BASE).media.upload(new Blob(['x']), 'post')).rejects.toMatchObject({ code: 'rate_limited' });
  });
});

describe('HTTP client · admin', () => {
  const overview = {
    range: '7d', accounts: { value: 412, previous: 400 }, newAccounts: { value: 12, previous: 0 }, activeUsers: { value: 80, previous: 90 },
    posts: { value: 30, previous: null }, errors24h: null, databaseBytes: 1, databaseLimitBytes: 2, mediaBytes: null,
    costUsd: null, costForecastUsd: null, series: [{ at: '2026-12-01T18:30:00.000Z', signups: 2, active: 40 }],
  };
  const people = {
    counts: { total: 1, byKind: [{ kind: 'student', n: 1 }], byCourse: [{ course: 'CSE', n: 1 }], byBatch: [{ batch: 2023, n: 1 }] },
    returning: { cohort: 0, returned: 0 },
    users: [{ name: 'Diya Verma', enrollment: 'E23CSEU0001', kind: 'student', course: 'CSE', year: 3, status: 'active', joinedOn: '2026-12-01', lastSeenOn: null }],
    matching: 1, nextCursor: null,
  };

  it('reads each tab from /admin/… and parses it with the shared schemas', async () => {
    const fetchMock = stubFetch(json(200, overview), json(200, people));
    const api = createHttpApi(BASE);
    expect(await api.admin.overview('7d')).toEqual(overview);
    expect(await api.admin.people({ q: 'diya', kind: 'student', batch: 2023, cursor: '50', course: undefined })).toEqual(people);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `${BASE}/admin/overview?range=7d`,
      `${BASE}/admin/people?q=diya&kind=student&batch=2023&cursor=50`,
    ]);
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'GET', credentials: 'include' });
  });

  it('asks for activity and system numbers', async () => {
    const fetchMock = stubFetch(json(200, { nope: true }), json(200, { nope: true }));
    const api = createHttpApi(BASE);
    // A reply that doesn't match the contract is `unavailable`, never shown half-parsed.
    await expect(api.admin.activity('30d')).rejects.toMatchObject({ code: 'unavailable' });
    await expect(api.admin.system()).rejects.toMatchObject({ code: 'unavailable' });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([`${BASE}/admin/activity?range=30d`, `${BASE}/admin/system`]);
  });

  it('rejects an accounts row that is missing a field', async () => {
    stubFetch(json(200, { ...people, users: [{ ...people.users[0], joinedOn: undefined }] }));
    await expect(createHttpApi(BASE).admin.people({})).rejects.toMatchObject({ code: 'unavailable' });
  });

  it("turns the API's 404 for non-admins into not_found", async () => {
    stubFetch(json(404, { error: { code: 'not_found', message: 'Not found.' } }));
    await expect(createHttpApi(BASE).admin.overview('7d')).rejects.toMatchObject({ code: 'not_found' });
  });
});
