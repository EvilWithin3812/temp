import { describe, expect, it } from 'vitest';
import { createMockApi } from './index';
import type { ConversationRow, RideRow, SeatRequestRow } from './seed';

type Api = ReturnType<typeof createMockApi>;
const ENROLLMENT = /E\d{2}[A-Z]{4}\d{4}/;

const rideDm = async (api: Api, conversationId: string) => {
  const c = await api.messages.get(conversationId);
  if (c.subject.kind !== 'ride') throw new Error('expected a ride DM');
  return { ...c, subject: c.subject };
};
const withRide = (rideId: string, patch: Partial<RideRow>) => (rows: RideRow[]) =>
  rows.map((r) => (r.id === rideId ? { ...r, ...patch } : r));
const plusRequests = (...extra: SeatRequestRow[]) => (rows: SeatRequestRow[]) => [...rows, ...extra];
const rideConversation = (id: string, rideId: string, starterId: string, ownerId: string): ConversationRow =>
  ({ id, subject: { kind: 'ride', rideId }, starterId, ownerId, createdAt: new Date().toISOString(), readCount: {} });

describe('mock Rides: list and detail', () => {
  it('lists upcoming rides soonest first, full ones included', async () => {
    const api = createMockApi({ signedIn: true });
    const list = await api.rides.list();
    expect(list.map((r) => r.id)).toEqual(['ride2', 'ride4', 'ride1', 'ride3', 'ride5', 'ride6']);
    expect(list.find((r) => r.id === 'ride4')).toMatchObject({ status: 'full', seatsTotal: 2 });
  });

  it('shows members by first name only, owner first, and my side of each ride', async () => {
    const api = createMockApi({ signedIn: true });
    expect(await api.rides.get('ride1')).toMatchObject({
      members: [{ name: 'Aarav', isOrganizer: true }, { name: 'Meera', isOrganizer: false }],
      isMine: false, myRequest: 'none', conversationId: null, seatsTotal: 4,
      note: 'Booking an Uber XL around 5:20. Small bags only.',
    });
    expect(await api.rides.get('ride3')).toMatchObject({ members: [{ name: 'Kabir', isOrganizer: true }], isMine: true, myRequest: 'none' });
    expect(await api.rides.get('ride4')).toMatchObject({ members: [{ name: 'Ishaan', isOrganizer: true }, { name: 'Dev', isOrganizer: false }] });
    const json = JSON.stringify(await api.rides.list());
    expect(json).not.toMatch(ENROLLMENT);
    expect(json).not.toMatch(/@|"course"|"year"/);
    await expect(api.rides.get('nope')).rejects.toMatchObject({ code: 'not_found' });
  });

  it('creates my ride, open, with me as the only member', async () => {
    const api = createMockApi({ signedIn: true });
    const departAt = new Date(Date.now() + 3_600_000).toISOString();
    const r = await api.rides.create({ direction: 'leaving', destination: 'Pari Chowk', departAt, seatsTotal: 3 });
    expect(r).toMatchObject({ status: 'open', isMine: true, members: [{ name: 'Kabir', isOrganizer: true }], conversationId: null });
    expect((await api.rides.mine()).map((x) => x.id)).toEqual([r.id, 'ride3', 'ride5', 'ride6']);
  });
});

describe('mock Rides: seat requests (rider)', () => {
  it('Ask for a seat opens one DM with the owner and files a request; repeating is idempotent', async () => {
    const api = createMockApi({ signedIn: true });
    const a = await api.rides.requestSeat('ride1');
    const b = await api.rides.requestSeat('ride1');
    expect(b.conversationId).toBe(a.conversationId);
    const c = await rideDm(api, a.conversationId);
    expect(c).toMatchObject({ role: 'rider', other: { name: 'Aarav' }, canReply: true });
    expect(c.other.enrollment).toBeUndefined();
    expect(c.subject).toMatchObject({
      id: 'ride1', destination: 'IGI Airport, T3', seatsTotal: 4, seatsTaken: 2, status: 'open', request: { status: 'requested' },
    });
    expect(await api.rides.get('ride1')).toMatchObject({ myRequest: 'requested', conversationId: a.conversationId });
    expect((await api.messages.list()).map((x) => x.id)).toContain(a.conversationId);
  });

  it("can't ask on my own ride (403), a full one (409, and no new DM) or a missing one (404)", async () => {
    const api = createMockApi({ signedIn: true });
    const before = (await api.messages.list()).length;
    await expect(api.rides.requestSeat('ride3')).rejects.toMatchObject({ code: 'forbidden' });
    await expect(api.rides.requestSeat('ride4')).rejects.toMatchObject({ code: 'conflict' });
    await expect(api.rides.requestSeat('nope')).rejects.toMatchObject({ code: 'not_found' });
    expect((await api.messages.list()).length).toBe(before);
  });

  it('withdraws a pending request, shows none, and can ask again in the same DM', async () => {
    const api = createMockApi({ signedIn: true });
    const { conversationId } = await api.rides.requestSeat('ride2');
    const { subject } = await rideDm(api, conversationId);
    await api.rides.withdrawRequest(subject.request!.id);
    expect((await rideDm(api, conversationId)).subject.request?.status).toBe('withdrawn');
    expect((await api.rides.get('ride2')).myRequest).toBe('none');
    await expect(api.rides.withdrawRequest(subject.request!.id)).rejects.toMatchObject({ code: 'conflict' });

    const again = await api.rides.requestSeat('ride2');
    expect(again.conversationId).toBe(conversationId);
    expect((await rideDm(api, conversationId)).subject.request).toEqual({ id: subject.request!.id, status: 'requested' });
  });

  it("can't decide on my own request, nor withdraw someone else's", async () => {
    const api = createMockApi({ signedIn: true });
    const { conversationId } = await api.rides.requestSeat('ride1');
    const { subject } = await rideDm(api, conversationId);
    await expect(api.rides.decideRequest(subject.request!.id, 'accept')).rejects.toMatchObject({ code: 'not_found' });
    await expect(api.rides.withdrawRequest('sr2')).rejects.toMatchObject({ code: 'not_found' }); // Riya's
  });

  it('a declined rider can ask again while the ride is open', async () => {
    const api = createMockApi({
      signedIn: true,
      seatRequests: plusRequests({ id: 'sr_me', rideId: 'ride2', riderId: 'a_me', status: 'declined' }),
    });
    expect((await api.rides.get('ride2')).myRequest).toBe('declined');
    const { conversationId } = await api.rides.requestSeat('ride2');
    expect((await rideDm(api, conversationId)).subject.request).toEqual({ id: 'sr_me', status: 'requested' });
  });

  it('an accepted rider sees the ride in mine(); asking again just returns the DM', async () => {
    const api = createMockApi({
      signedIn: true,
      seatRequests: plusRequests({ id: 'sr_me', rideId: 'ride1', riderId: 'a_me', status: 'accepted' }),
      conversations: (rows) => [...rows, rideConversation('dm_me', 'ride1', 'a_me', 'a_451')],
    });
    const mine = await api.rides.mine();
    expect(mine.map((r) => r.id)).toEqual(['ride1', 'ride3', 'ride5', 'ride6']);
    expect(mine[0]).toMatchObject({ isMine: false, myRequest: 'accepted', conversationId: 'dm_me' });
    expect(await api.rides.requestSeat('ride1')).toEqual({ conversationId: 'dm_me' });
  });
});

describe('mock Rides: deciding (owner)', () => {
  it("shows Riya's request on my DLF ride in a DM with her first name only", async () => {
    const api = createMockApi({ signedIn: true });
    const c = await rideDm(api, 'dm3');
    expect(c).toMatchObject({
      role: 'organizer', other: { name: 'Riya' }, unread: 1, canReply: true,
      subject: { id: 'ride3', seatsTotal: 4, seatsTaken: 1, status: 'open', request: { id: 'sr2', status: 'requested' } },
    });
    expect(c.other.enrollment).toBeUndefined();
    expect(c.lastMessage).toMatchObject({ text: "Hi! Can I take a seat? I'll split the fare.", mine: false });
  });

  it('accept takes a seat, adds the rider to the members, and is answered only once', async () => {
    const api = createMockApi({ signedIn: true });
    await api.rides.decideRequest('sr2', 'accept');
    expect((await rideDm(api, 'dm3')).subject).toMatchObject({ seatsTaken: 2, status: 'open', request: { status: 'accepted' } });
    expect((await api.rides.get('ride3')).members).toEqual([
      { name: 'Kabir', isOrganizer: true, isMe: true },
      { name: 'Riya', isOrganizer: false, isMe: false, requestId: 'sr2' },
    ]);
    await expect(api.rides.decideRequest('sr2', 'decline')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('decline leaves the seats alone', async () => {
    const api = createMockApi({ signedIn: true });
    await api.rides.decideRequest('sr2', 'decline');
    expect((await rideDm(api, 'dm3')).subject).toMatchObject({ seatsTaken: 1, request: { status: 'declined' } });
    expect((await rideDm(api, 'dm3')).subject.request?.declinedBecauseFull).toBeUndefined();
  });

  it('accept is refused once the ride is full; decline still works', async () => {
    const api = createMockApi({ signedIn: true, rides: withRide('ride3', { status: 'full' }) });
    await expect(api.rides.decideRequest('sr2', 'accept')).rejects.toMatchObject({ code: 'conflict' });
    await api.rides.decideRequest('sr2', 'decline');
  });
});

describe('mock Rides: the last seat', () => {
  /** My DLF ride with one seat left, Riya and Dev both waiting, each in a DM with me. */
  const lastSeat = () => createMockApi({
    signedIn: true,
    rides: withRide('ride3', { seatsTotal: 2 }),
    seatRequests: plusRequests({ id: 'sr_dev', rideId: 'ride3', riderId: 'a_118', status: 'requested' }),
    conversations: (rows) => [...rows, rideConversation('dm_dev', 'ride3', 'a_118', 'a_me')],
  });

  it('makes the ride full and auto-declines every other waiting request (declinedBecauseFull)', async () => {
    const api = lastSeat();
    await api.rides.decideRequest('sr2', 'accept');
    expect(await api.rides.get('ride3')).toMatchObject({ status: 'full', members: [{ name: 'Kabir' }, { name: 'Riya' }] });
    const dev = await rideDm(api, 'dm_dev');
    expect(dev.subject.request).toEqual({ id: 'sr_dev', status: 'declined', declinedBecauseFull: true });
    await expect(api.rides.decideRequest('sr_dev', 'accept')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('keeps the accepted rider chatting; the auto-declined DM goes read-only and send is refused', async () => {
    const api = lastSeat();
    await api.rides.decideRequest('sr2', 'accept');
    expect((await rideDm(api, 'dm3')).canReply).toBe(true);
    await expect(api.messages.send('dm3', 'See you at the hostel circle')).resolves.toMatchObject({ mine: true });
    expect((await rideDm(api, 'dm_dev')).canReply).toBe(false);
    await expect(api.messages.send('dm_dev', 'Sorry!')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('a rider who was auto-declined sees it, cannot write, and cannot ask again', async () => {
    const api = createMockApi({
      signedIn: true,
      rides: withRide('ride2', { seatsTotal: 2, status: 'full' }),
      seatRequests: plusRequests(
        { id: 'sr_dev', rideId: 'ride2', riderId: 'a_118', status: 'accepted' },
        { id: 'sr_me', rideId: 'ride2', riderId: 'a_me', status: 'declined', declinedBecauseFull: true },
      ),
      conversations: (rows) => [...rows, rideConversation('dm_me', 'ride2', 'a_me', 'a_213')],
    });
    const c = await rideDm(api, 'dm_me');
    expect(c).toMatchObject({ role: 'rider', canReply: false, subject: { status: 'full', seatsTaken: 2, request: { declinedBecauseFull: true } } });
    await expect(api.messages.send('dm_me', 'Any room?')).rejects.toMatchObject({ code: 'conflict' });
    await expect(api.rides.requestSeat('ride2')).rejects.toMatchObject({ code: 'conflict' });
    expect(await api.rides.get('ride2')).toMatchObject({ myRequest: 'declined', conversationId: 'dm_me' });
  });

  it('a re-request after an auto-decline clears declinedBecauseFull', async () => {
    const api = createMockApi({
      signedIn: true,
      seatRequests: plusRequests({ id: 'sr_me', rideId: 'ride2', riderId: 'a_me', status: 'declined', declinedBecauseFull: true }),
      conversations: (rows) => [...rows, rideConversation('dm_me', 'ride2', 'a_me', 'a_213')],
    });
    await api.rides.requestSeat('ride2');
    expect((await rideDm(api, 'dm_me')).subject.request).toEqual({ id: 'sr_me', status: 'requested' });
  });
});

describe('mock Rides: leaving (rider)', () => {
  /** I'm in Meera's Knowledge Park ride (ride2, 4 seats, owner + me). */
  const riding = (rides?: (rows: RideRow[]) => RideRow[], ...extra: SeatRequestRow[]) => createMockApi({
    signedIn: true,
    ...(rides ? { rides } : {}),
    seatRequests: plusRequests({ id: 'sr_me', rideId: 'ride2', riderId: 'a_me', status: 'accepted' }, ...extra),
    conversations: (rows) => [...rows, rideConversation('dm_me', 'ride2', 'a_me', 'a_213')],
  });

  it('accepted → left: frees my seat, shows none, drops it from mine(), and the DM stays open', async () => {
    const api = riding();
    expect((await api.rides.get('ride2')).members).toHaveLength(2);
    await api.rides.leave('ride2');
    expect(await api.rides.get('ride2')).toMatchObject({ status: 'open', myRequest: 'none', members: [{ name: 'Meera' }], conversationId: 'dm_me' });
    expect((await api.rides.mine()).map((r) => r.id)).not.toContain('ride2');
    const c = await rideDm(api, 'dm_me');
    expect(c).toMatchObject({ canReply: true, subject: { seatsTaken: 1, status: 'open', request: { id: 'sr_me', status: 'left' } } });
  });

  it('a full ride goes back to open', async () => {
    const api = createMockApi({
      signedIn: true,
      rides: withRide('ride2', { seatsTotal: 2, status: 'full' }),
      seatRequests: plusRequests(
        { id: 'sr_me', rideId: 'ride2', riderId: 'a_me', status: 'accepted' },
      ),
    });
    await api.rides.leave('ride2');
    expect(await api.rides.get('ride2')).toMatchObject({ status: 'open', members: [{ name: 'Meera' }] });
    // Now open again, so asking for a seat works (left → requested).
    await expect(api.rides.requestSeat('ride2')).resolves.toMatchObject({ conversationId: expect.any(String) });
  });

  it("auto-declined requests stay declined when a seat frees up (those riders may ask again)", async () => {
    let rows: SeatRequestRow[] = [];
    const api = createMockApi({
      signedIn: true,
      rides: withRide('ride2', { seatsTotal: 2, status: 'full' }),
      seatRequests: (seeded) => (rows = [
        ...seeded,
        { id: 'sr_me', rideId: 'ride2', riderId: 'a_me', status: 'accepted' },
        { id: 'sr_dev', rideId: 'ride2', riderId: 'a_118', status: 'declined', declinedBecauseFull: true },
      ]),
    });
    await api.rides.leave('ride2');
    expect(rows.find((r) => r.id === 'sr_dev')).toEqual({ id: 'sr_dev', rideId: 'ride2', riderId: 'a_118', status: 'declined', declinedBecauseFull: true });
    expect((await api.rides.get('ride2')).status).toBe('open');
  });

  it('409 unless I am accepted (none, requested, already left) or the ride has departed; 404 unknown', async () => {
    const api = createMockApi({ signedIn: true });
    await expect(api.rides.leave('ride1')).rejects.toMatchObject({ code: 'conflict' }); // never asked
    await api.rides.requestSeat('ride1');
    await expect(api.rides.leave('ride1')).rejects.toMatchObject({ code: 'conflict' }); // only requested
    await expect(api.rides.leave('nope')).rejects.toMatchObject({ code: 'not_found' });

    const twice = riding();
    await twice.rides.leave('ride2');
    await expect(twice.rides.leave('ride2')).rejects.toMatchObject({ code: 'conflict' });

    const departed = riding(withRide('ride2', { departAt: new Date(Date.now() - 60_000).toISOString() }));
    await expect(departed.rides.leave('ride2')).rejects.toMatchObject({ code: 'conflict' });
    const cancelled = riding(withRide('ride2', { status: 'cancelled' }));
    await expect(cancelled.rides.leave('ride2')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('left → requested: asking again reuses the same request and DM while open', async () => {
    const api = riding();
    await api.rides.leave('ride2');
    expect(await api.rides.requestSeat('ride2')).toEqual({ conversationId: 'dm_me' });
    expect((await rideDm(api, 'dm_me')).subject.request).toEqual({ id: 'sr_me', status: 'requested' });
    expect((await api.rides.get('ride2')).myRequest).toBe('requested');
  });

  it('a closed ride: leaving still works but the DM goes read-only and asking again is refused', async () => {
    const api = riding(withRide('ride2', { status: 'closed' }));
    await api.rides.leave('ride2');
    expect(await api.rides.get('ride2')).toMatchObject({ status: 'closed', myRequest: 'none' });
    expect((await rideDm(api, 'dm_me')).canReply).toBe(false);
    await expect(api.rides.requestSeat('ride2')).rejects.toMatchObject({ code: 'conflict' });
  });
});
