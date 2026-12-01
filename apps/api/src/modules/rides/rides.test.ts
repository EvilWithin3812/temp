import { conversation, ride, type Conversation, type Ride } from '@circle/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { AARAV, createHarness, DEV, ISHAAN, KABIR, MEERA, RIYA, rideInput, type Harness } from '../../testing/harness';
import { RIDE_LIST_GRACE_MS } from './service';

const HOUR = 60 * 60 * 1000;
const UNKNOWN = '00000000-0000-4000-8000-000000000000';

describe('rides API', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
  });

  const create = async (as: string, overrides: Record<string, unknown> = {}, inHours = 24) => {
    const res = await h.post('/api/rides', as, rideInput(h, overrides, inHours));
    expect(res.status).toBe(201);
    return ride.parse(res.body);
  };
  const ask = (as: string, id: string) => h.post(`/api/rides/${id}/requests`, as);
  const list = async (as: string) => ((await h.get('/api/rides', as)).body as Ride[]).map((r) => ride.parse(r));
  const get = async (as: string, id: string) => ride.parse((await h.get(`/api/rides/${id}`, as)).body);
  const dm = async (as: string, id: string): Promise<Conversation> =>
    conversation.parse((await h.get(`/api/messages/${id}`, as)).body);
  /** The request id, as the owner sees it in the DM. */
  const requestIdIn = async (owner: string, conversationId: string) => {
    const c = await dm(owner, conversationId);
    if (c.subject.kind !== 'ride' || !c.subject.request) throw new Error('no request in conversation');
    return c.subject.request.id;
  };
  const askAndGetRequest = async (rider: string, owner: string, rideId: string) => {
    const res = await ask(rider, rideId);
    expect(res.status).toBe(200);
    const conversationId = res.body.conversationId as string;
    return { conversationId, requestId: await requestIdIn(owner, conversationId) };
  };
  const decide = (as: string, requestId: string, action: 'accept' | 'decline' | 'withdraw') =>
    h.post(`/api/rides/requests/${requestId}/${action}`, as);
  const send = (as: string, conversationId: string, text = 'Hi') =>
    h.post(`/api/messages/${conversationId}/messages`, as, { text });
  const setStatus = (rideId: string, to: Ride['status']) =>
    h.repos.rides.withLockedRide(rideId, (r, tx) => tx.updateRideStatus(r.status, to));

  describe('create', () => {
    it('creates an open ride with me as the only member (first name only)', async () => {
      const r = await create(KABIR, { note: 'Small bags only.', windowEnd: new Date(h.clock.now().getTime() + 24.5 * HOUR).toISOString() });
      expect(r).toMatchObject({
        direction: 'leaving',
        destination: 'IGI Airport, T3',
        seatsTotal: 4,
        members: [{ name: 'Kabir', isOrganizer: true }],
        note: 'Small bags only.',
        status: 'open',
        isMine: true,
        myRequest: 'none',
        conversationId: null,
      });
      expect(r.windowEnd).toBeDefined();
      expect(r.meetPoint).toBeUndefined();
      expect(Object.keys(r.members[0]!).sort()).toEqual(['isOrganizer', 'name']);
    });

    it.each([
      ['a past departure', { departAt: new Date('2020-01-01T00:00:00Z').toISOString() }],
      ['an unparseable departure', { departAt: 'tomorrow-ish' }],
      ['a window ending before departure', { windowEnd: new Date('2020-01-01T00:00:00Z').toISOString() }],
      ['an empty destination', { destination: '  ' }],
      ['a destination over 60 chars', { destination: 'x'.repeat(61) }],
      ['too many seats', { seatsTotal: 7 }],
      ['zero seats', { seatsTotal: 0 }],
      ['an unknown direction', { direction: 'sideways' }],
      ['a note over 200 chars', { note: 'x'.repeat(201) }],
    ])('rejects %s with 400', async (_label, overrides) => {
      const res = await h.post('/api/rides', KABIR, rideInput(h, overrides));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid');
    });

    it('staff can offer a ride', async () => {
      const staff = await h.staff();
      const r = await h.services.rides.create(staff, rideInput(h) as Parameters<typeof h.services.rides.create>[1]);
      expect(r.members).toEqual([{ name: 'Rahul', isOrganizer: true }]);
    });
  });

  describe('list and get', () => {
    it('shows upcoming rides soonest first, full ones included', async () => {
      const late = await create(KABIR, {}, 48);
      const fullSoon = await create(AARAV, { seatsTotal: 2 }, 2);
      const early = await create(MEERA, {}, 5);
      const { requestId } = await askAndGetRequest(RIYA, AARAV, fullSoon.id);
      expect((await decide(AARAV, requestId, 'accept')).status).toBe(204);

      expect((await list(DEV)).map((r) => [r.id, r.status])).toEqual([
        [fullSoon.id, 'full'],
        [early.id, 'open'],
        [late.id, 'open'],
      ]);
    });

    it('keeps a ride for 2 h after departure, then drops it', async () => {
      const r = await create(KABIR, {}, 1);
      h.clock.advance(HOUR + RIDE_LIST_GRACE_MS - 10_000);
      expect((await list(AARAV)).map((x) => x.id)).toEqual([r.id]);
      h.clock.advance(20_000);
      expect(await list(AARAV)).toEqual([]);
      expect((await h.get('/api/rides/mine', KABIR)).body).toEqual([]);
    });

    it('drops cancelled and completed rides', async () => {
      const a = await create(KABIR);
      const b = await create(AARAV);
      await setStatus(a.id, 'cancelled');
      await setStatus(b.id, 'completed');
      expect(await list(MEERA)).toEqual([]);
    });

    it('shows my request and my DM per viewer', async () => {
      const r = await create(KABIR);
      const { conversationId } = await askAndGetRequest(RIYA, KABIR, r.id);
      expect(await get(RIYA, r.id)).toMatchObject({ isMine: false, myRequest: 'requested', conversationId });
      expect(await get(AARAV, r.id)).toMatchObject({ myRequest: 'none', conversationId: null });
      expect(await get(KABIR, r.id)).toMatchObject({ isMine: true, myRequest: 'none', conversationId: null });
    });

    it('get: 404 unknown, 400 malformed', async () => {
      expect((await h.get(`/api/rides/${UNKNOWN}`, KABIR)).status).toBe(404);
      expect((await h.get('/api/rides/nope', KABIR)).status).toBe(400);
    });

    it('needs a signed-in user', async () => {
      expect((await h.get('/api/rides')).status).toBe(401);
      expect((await h.post('/api/rides', undefined, rideInput(h))).status).toBe(401);
    });
  });

  describe('ask for a seat', () => {
    let r: Ride;
    beforeEach(async () => {
      r = await create(KABIR, { seatsTotal: 3 });
    });

    it('creates a DM and a requested seat request; idempotent', async () => {
      const first = await ask(RIYA, r.id);
      expect(first.status).toBe(200);
      expect(first.body).toEqual({ conversationId: expect.any(String) });
      const again = await ask(RIYA, r.id);
      expect(again.body.conversationId).toBe(first.body.conversationId);
      expect(await get(RIYA, r.id)).toMatchObject({ myRequest: 'requested', conversationId: first.body.conversationId });
    });

    it('is idempotent once accepted too', async () => {
      const { conversationId, requestId } = await askAndGetRequest(RIYA, KABIR, r.id);
      await decide(KABIR, requestId, 'accept');
      const again = await ask(RIYA, r.id);
      expect(again.status).toBe(200);
      expect(again.body.conversationId).toBe(conversationId);
    });

    it('can ask again after a decline or a withdraw (same request, same DM)', async () => {
      const { conversationId, requestId } = await askAndGetRequest(RIYA, KABIR, r.id);
      expect((await decide(KABIR, requestId, 'decline')).status).toBe(204);
      expect(await get(RIYA, r.id)).toMatchObject({ myRequest: 'declined' });

      expect((await ask(RIYA, r.id)).body.conversationId).toBe(conversationId);
      expect(await requestIdIn(KABIR, conversationId)).toBe(requestId);
      expect(await get(RIYA, r.id)).toMatchObject({ myRequest: 'requested' });

      expect((await decide(RIYA, requestId, 'withdraw')).status).toBe(204);
      expect(await get(RIYA, r.id)).toMatchObject({ myRequest: 'none' }); // withdrawn reads as none
      expect((await ask(RIYA, r.id)).status).toBe(200);
      expect(await get(RIYA, r.id)).toMatchObject({ myRequest: 'requested' });
    });

    it("can't ask in your own ride (403)", async () => {
      const res = await ask(KABIR, r.id);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('forbidden');
    });

    it('404 for an unknown ride, 400 for a malformed id', async () => {
      expect((await ask(RIYA, UNKNOWN)).status).toBe(404);
      expect((await ask(RIYA, 'nope')).status).toBe(400);
    });

    it('409 when the ride is full, and no DM is created', async () => {
      const small = await create(AARAV, { seatsTotal: 2 });
      const { requestId } = await askAndGetRequest(RIYA, AARAV, small.id);
      await decide(AARAV, requestId, 'accept');
      const res = await ask(MEERA, small.id);
      expect(res.status).toBe(409);
      expect(res.body.error).toEqual({ code: 'conflict', message: 'This ride is full' });
      expect((await h.get('/api/messages', MEERA)).body).toEqual([]);
      expect(await get(MEERA, small.id)).toMatchObject({ myRequest: 'none', conversationId: null });
    });

    it('409 when closed, cancelled or past', async () => {
      await setStatus(r.id, 'closed');
      expect((await ask(RIYA, r.id)).status).toBe(409);
      await setStatus(r.id, 'cancelled');
      expect((await ask(RIYA, r.id)).status).toBe(409);
      const soon = await create(MEERA, {}, 1);
      h.clock.advance(HOUR + RIDE_LIST_GRACE_MS);
      expect((await ask(RIYA, soon.id)).status).toBe(409);
      expect((await h.get('/api/messages', RIYA)).body).toEqual([]);
    });

    it('a declined rider can’t ask again once the ride is full (409)', async () => {
      const small = await create(AARAV, { seatsTotal: 2 });
      const a = await askAndGetRequest(RIYA, AARAV, small.id);
      const b = await askAndGetRequest(MEERA, AARAV, small.id);
      await decide(AARAV, a.requestId, 'accept');
      expect(await get(MEERA, small.id)).toMatchObject({ myRequest: 'declined', conversationId: b.conversationId });
      expect((await ask(MEERA, small.id)).status).toBe(409);
    });
  });

  describe('decide', () => {
    it('accept takes a seat: the rider joins the members', async () => {
      const r = await create(KABIR, { seatsTotal: 4 });
      const { requestId, conversationId } = await askAndGetRequest(RIYA, KABIR, r.id);
      expect((await decide(KABIR, requestId, 'accept')).status).toBe(204);
      expect(await get(AARAV, r.id)).toMatchObject({
        status: 'open',
        members: [
          { name: 'Kabir', isOrganizer: true },
          { name: 'Riya', isOrganizer: false },
        ],
      });
      expect((await dm(RIYA, conversationId)).subject).toMatchObject({
        seatsTaken: 2,
        request: { id: requestId, status: 'accepted', declinedBecauseFull: false },
      });
      expect(await get(RIYA, r.id)).toMatchObject({ myRequest: 'accepted' });
    });

    it('the last seat makes it full and auto-declines every waiting request', async () => {
      const r = await create(KABIR, { seatsTotal: 3 });
      const riya = await askAndGetRequest(RIYA, KABIR, r.id);
      const meera = await askAndGetRequest(MEERA, KABIR, r.id);
      const aarav = await askAndGetRequest(AARAV, KABIR, r.id);
      const dev = await askAndGetRequest(DEV, KABIR, r.id);
      await decide(DEV, dev.requestId, 'withdraw');

      await decide(KABIR, riya.requestId, 'accept');
      expect(await get(ISHAAN, r.id)).toMatchObject({ status: 'open' });
      await decide(KABIR, meera.requestId, 'accept');

      expect(await get(ISHAAN, r.id)).toMatchObject({
        status: 'full',
        members: [
          { name: 'Kabir', isOrganizer: true },
          { name: 'Riya', isOrganizer: false },
          { name: 'Meera', isOrganizer: false },
        ],
      });
      expect((await dm(AARAV, aarav.conversationId)).subject).toMatchObject({
        status: 'full',
        seatsTaken: 3,
        request: { status: 'declined', declinedBecauseFull: true },
      });
      expect(await get(AARAV, r.id)).toMatchObject({ myRequest: 'declined' });
      // Withdrawn requests stay withdrawn.
      expect((await dm(KABIR, dev.conversationId)).subject).toMatchObject({ request: { status: 'withdrawn', declinedBecauseFull: false } });
      // Accepting an auto-declined request is a conflict.
      expect((await decide(KABIR, aarav.requestId, 'accept')).status).toBe(409);
    });

    it('a manual decline is not "because full"', async () => {
      const r = await create(KABIR);
      const { requestId, conversationId } = await askAndGetRequest(RIYA, KABIR, r.id);
      expect((await decide(KABIR, requestId, 'decline')).status).toBe(204);
      expect((await dm(RIYA, conversationId)).subject).toMatchObject({ request: { status: 'declined', declinedBecauseFull: false } });
      expect(await get(RIYA, r.id)).toMatchObject({ myRequest: 'declined', members: [{ name: 'Kabir', isOrganizer: true }] });
    });

    it('accept when full → 409 "This ride is full"', async () => {
      const r = await create(KABIR, { seatsTotal: 3 });
      const a = await askAndGetRequest(RIYA, KABIR, r.id);
      const b = await askAndGetRequest(MEERA, KABIR, r.id);
      await decide(KABIR, a.requestId, 'accept');
      await decide(KABIR, b.requestId, 'accept');
      // Waiting requests were auto-declined, so plant one directly: accept still needs `open`.
      const dev = await h.services.accounts.findByEnrollment(DEV);
      if (!dev) throw new Error('missing');
      const late = await h.repos.rides.insertRequest({ rideId: r.id, riderAuthorId: dev.authorId, createdAt: h.clock.now() });
      if (!late) throw new Error('insert failed');
      const res = await decide(KABIR, late.id, 'accept');
      expect(res.status).toBe(409);
      expect(res.body.error).toEqual({ code: 'conflict', message: 'This ride is full' });
    });

    it('accept on a closed ride → 409', async () => {
      const r = await create(KABIR);
      const { requestId } = await askAndGetRequest(RIYA, KABIR, r.id);
      await setStatus(r.id, 'closed');
      expect((await decide(KABIR, requestId, 'accept')).status).toBe(409);
      expect((await decide(KABIR, requestId, 'decline')).status).toBe(204);
    });

    it('two concurrent accepts for the last seat fill it once', async () => {
      const r = await create(KABIR, { seatsTotal: 2 });
      const a = await askAndGetRequest(RIYA, KABIR, r.id);
      const b = await askAndGetRequest(MEERA, KABIR, r.id);
      const results = await Promise.all([decide(KABIR, a.requestId, 'accept'), decide(KABIR, b.requestId, 'accept')]);
      expect(results.map((x) => x.status).sort()).toEqual([204, 409]);
      const after = await get(DEV, r.id);
      expect(after.status).toBe('full');
      expect(after.members).toHaveLength(2);
    });

    it('409 unless the request is requested', async () => {
      const r = await create(KABIR);
      const { requestId } = await askAndGetRequest(RIYA, KABIR, r.id);
      await decide(KABIR, requestId, 'decline');
      expect((await decide(KABIR, requestId, 'accept')).status).toBe(409);
      expect((await decide(KABIR, requestId, 'decline')).status).toBe(409);
    });

    it('404 for anyone but the owner (the rider included), and for unknown ids', async () => {
      const r = await create(KABIR);
      const { requestId } = await askAndGetRequest(RIYA, KABIR, r.id);
      for (const as of [RIYA, AARAV]) {
        for (const action of ['accept', 'decline'] as const) {
          const res = await decide(as, requestId, action);
          expect(res.status).toBe(404);
          expect(res.body.error.code).toBe('not_found');
        }
      }
      expect((await decide(KABIR, UNKNOWN, 'accept')).status).toBe(404);
      expect(await get(RIYA, r.id)).toMatchObject({ myRequest: 'requested' });
    });
  });

  describe('withdraw', () => {
    it('only the rider, only while requested', async () => {
      const r = await create(KABIR);
      const { requestId } = await askAndGetRequest(RIYA, KABIR, r.id);
      expect((await decide(KABIR, requestId, 'withdraw')).status).toBe(404); // owner can't
      expect((await decide(AARAV, requestId, 'withdraw')).status).toBe(404);
      expect((await decide(RIYA, requestId, 'withdraw')).status).toBe(204);
      expect((await decide(RIYA, requestId, 'withdraw')).status).toBe(409);
      expect((await decide(KABIR, requestId, 'accept')).status).toBe(409);
    });

    it("can't withdraw once accepted (409)", async () => {
      const r = await create(KABIR);
      const { requestId } = await askAndGetRequest(RIYA, KABIR, r.id);
      await decide(KABIR, requestId, 'accept');
      expect((await decide(RIYA, requestId, 'withdraw')).status).toBe(409);
    });
  });

  describe('leave', () => {
    const leave = (as: string, rideId: string) => h.post(`/api/rides/${rideId}/leave`, as);
    /** Ask, then the owner accepts. */
    const join = async (rider: string, owner: string, rideId: string) => {
      const ids = await askAndGetRequest(rider, owner, rideId);
      expect((await decide(owner, ids.requestId, 'accept')).status).toBe(204);
      return ids;
    };

    it('frees my seat: members shrink, myRequest is none, the DM says left and can still reply', async () => {
      const r = await create(KABIR, { seatsTotal: 4 });
      const riya = await join(RIYA, KABIR, r.id);
      await join(MEERA, KABIR, r.id);
      expect((await get(DEV, r.id)).members).toHaveLength(3);

      const res = await leave(RIYA, r.id);
      expect(res.status).toBe(204);
      expect(res.text).toBe('');

      expect(await get(DEV, r.id)).toMatchObject({
        status: 'open',
        members: [
          { name: 'Kabir', isOrganizer: true },
          { name: 'Meera', isOrganizer: false },
        ],
      });
      expect(await get(RIYA, r.id)).toMatchObject({ myRequest: 'none', conversationId: riya.conversationId });
      const c = await dm(RIYA, riya.conversationId);
      expect(c.subject).toMatchObject({
        seatsTaken: 2,
        request: { id: riya.requestId, status: 'left', declinedBecauseFull: false },
      });
      expect(c.canReply).toBe(true); // the ride is open
      expect((await dm(KABIR, riya.conversationId)).subject).toMatchObject({ request: { status: 'left' } });
      expect((await send(RIYA, riya.conversationId)).status).toBe(201);
    });

    it('mine no longer lists the ride for the rider (the owner still has it)', async () => {
      const r = await create(KABIR);
      await join(RIYA, KABIR, r.id);
      expect(((await h.get('/api/rides/mine', RIYA)).body as Ride[]).map((x) => x.id)).toEqual([r.id]);
      expect((await leave(RIYA, r.id)).status).toBe(204);
      expect((await h.get('/api/rides/mine', RIYA)).body).toEqual([]);
      expect(((await h.get('/api/rides/mine', KABIR)).body as Ride[]).map((x) => x.id)).toEqual([r.id]);
    });

    it('a full ride goes back to open; auto-declined riders stay declined but can ask again and reply', async () => {
      const r = await create(KABIR, { seatsTotal: 3 });
      const riya = await join(RIYA, KABIR, r.id);
      const waiting = await askAndGetRequest(AARAV, KABIR, r.id);
      await join(MEERA, KABIR, r.id); // last seat: full, Aarav auto-declined
      expect(await get(DEV, r.id)).toMatchObject({ status: 'full' });
      expect((await dm(AARAV, waiting.conversationId)).canReply).toBe(false);
      expect((await dm(RIYA, riya.conversationId)).canReply).toBe(true);

      expect((await leave(RIYA, r.id)).status).toBe(204);

      expect(await get(DEV, r.id)).toMatchObject({
        status: 'open',
        members: [
          { name: 'Kabir', isOrganizer: true },
          { name: 'Meera', isOrganizer: false },
        ],
      });
      const aaravDm = await dm(AARAV, waiting.conversationId);
      expect(aaravDm.subject).toMatchObject({
        status: 'open',
        seatsTaken: 2,
        request: { status: 'declined', declinedBecauseFull: true },
      });
      expect(aaravDm.canReply).toBe(true);
      expect((await dm(KABIR, waiting.conversationId)).canReply).toBe(true);
      expect((await send(AARAV, waiting.conversationId)).status).toBe(201);
      expect(await get(AARAV, r.id)).toMatchObject({ myRequest: 'declined' });

      // Aarav asks again (same request, same DM) and can be accepted into the freed seat.
      expect((await ask(AARAV, r.id)).body.conversationId).toBe(waiting.conversationId);
      expect((await dm(KABIR, waiting.conversationId)).subject).toMatchObject({
        request: { status: 'requested', declinedBecauseFull: false },
      });
      expect((await decide(KABIR, waiting.requestId, 'accept')).status).toBe(204);
      expect(await get(DEV, r.id)).toMatchObject({ status: 'full' });
    });

    it('the rider can ask again after leaving (same request, same DM) while the ride is open', async () => {
      const r = await create(KABIR);
      const { conversationId, requestId } = await join(RIYA, KABIR, r.id);
      expect((await leave(RIYA, r.id)).status).toBe(204);
      const again = await ask(RIYA, r.id);
      expect(again.status).toBe(200);
      expect(again.body.conversationId).toBe(conversationId);
      expect(await requestIdIn(KABIR, conversationId)).toBe(requestId);
      expect(await get(RIYA, r.id)).toMatchObject({ myRequest: 'requested' });
      expect((await decide(KABIR, requestId, 'accept')).status).toBe(204);
      expect(await get(RIYA, r.id)).toMatchObject({ myRequest: 'accepted' });
    });

    it("can't ask again after leaving once the ride is full (409)", async () => {
      const r = await create(KABIR, { seatsTotal: 3 });
      await join(RIYA, KABIR, r.id);
      expect((await leave(RIYA, r.id)).status).toBe(204);
      await join(MEERA, KABIR, r.id);
      await join(AARAV, KABIR, r.id); // full again
      const res = await ask(RIYA, r.id);
      expect(res.status).toBe(409);
      expect(res.body.error).toEqual({ code: 'conflict', message: 'This ride is full' });
    });

    it('409 unless I hold an accepted seat (never asked, pending, declined, withdrawn, already left)', async () => {
      const r = await create(KABIR);
      expect((await leave(AARAV, r.id)).status).toBe(409); // never asked
      const pending = await askAndGetRequest(RIYA, KABIR, r.id);
      const res = await leave(RIYA, r.id);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('conflict');
      await decide(KABIR, pending.requestId, 'decline');
      expect((await leave(RIYA, r.id)).status).toBe(409);
      const meera = await askAndGetRequest(MEERA, KABIR, r.id);
      await decide(MEERA, meera.requestId, 'withdraw');
      expect((await leave(MEERA, r.id)).status).toBe(409);
      await join(DEV, KABIR, r.id);
      expect((await leave(DEV, r.id)).status).toBe(204);
      expect((await leave(DEV, r.id)).status).toBe(409); // already left
      expect(await get(RIYA, r.id)).toMatchObject({ myRequest: 'declined' });
    });

    it('409 once the ride has departed, or is closed / cancelled / completed', async () => {
      const soon = await create(KABIR, {}, 1);
      await join(RIYA, KABIR, soon.id);
      h.clock.advance(HOUR + 1000);
      const res = await leave(RIYA, soon.id);
      expect(res.status).toBe(409);
      expect(res.body.error).toEqual({ code: 'conflict', message: 'This ride has already left' });
      expect(await get(RIYA, soon.id)).toMatchObject({ myRequest: 'accepted' });

      for (const status of ['closed', 'cancelled', 'completed'] as const) {
        const r = await create(AARAV);
        await join(MEERA, AARAV, r.id);
        await setStatus(r.id, status);
        expect((await leave(MEERA, r.id)).status).toBe(409);
        expect(await get(MEERA, r.id)).toMatchObject({ myRequest: 'accepted' });
      }
    });

    it("the owner can't leave their own ride (403)", async () => {
      const r = await create(KABIR);
      const res = await leave(KABIR, r.id);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('forbidden');
    });

    it('404 unknown ride, 400 malformed id, 401 signed out', async () => {
      expect((await leave(RIYA, UNKNOWN)).status).toBe(404);
      expect((await leave(RIYA, 'nope')).status).toBe(400);
      const r = await create(KABIR);
      expect((await h.post(`/api/rides/${r.id}/leave`)).status).toBe(401);
    });

    it('a leave and accepts racing for the same seats never overfill the ride', async () => {
      const r = await create(KABIR, { seatsTotal: 3 });
      await join(RIYA, KABIR, r.id);
      const b = await askAndGetRequest(MEERA, KABIR, r.id);
      const c = await askAndGetRequest(AARAV, KABIR, r.id);
      const results = await Promise.all([
        leave(RIYA, r.id),
        decide(KABIR, b.requestId, 'accept'),
        decide(KABIR, c.requestId, 'accept'),
      ]);
      expect(results[0]!.status).toBe(204);
      const after = await get(DEV, r.id);
      expect(after.members.length).toBeLessThanOrEqual(3);
      expect(after.status).toBe(after.members.length === 3 ? 'full' : 'open');
      expect(after.members.map((m) => m.name)).not.toContain('Riya');
    });
  });

  it('mine: upcoming rides I own or was accepted into, soonest first', async () => {
    const own = await create(RIYA, {}, 30);
    const accepted = await create(KABIR, {}, 5);
    const requestedOnly = await create(AARAV, {}, 3);
    const declined = await create(MEERA, {}, 4);
    await create(ISHAAN, {}, 6); // not involved
    const cancelledOwn = await create(RIYA, {}, 7);
    await setStatus(cancelledOwn.id, 'cancelled');

    await decide(KABIR, (await askAndGetRequest(RIYA, KABIR, accepted.id)).requestId, 'accept');
    await askAndGetRequest(RIYA, AARAV, requestedOnly.id);
    await decide(MEERA, (await askAndGetRequest(RIYA, MEERA, declined.id)).requestId, 'decline');

    const res = await h.get('/api/rides/mine', RIYA);
    expect(res.status).toBe(200);
    expect((res.body as Ride[]).map((r) => [r.id, r.isMine, r.myRequest])).toEqual([
      [accepted.id, false, 'accepted'],
      [own.id, true, 'none'],
    ]);
  });

  describe('ride DMs', () => {
    it('show role rider / organizer, the ride subject with the request, and first names only', async () => {
      const r = await create(KABIR, { seatsTotal: 3, destination: 'DLF Mall of India' });
      const { conversationId, requestId } = await askAndGetRequest(RIYA, KABIR, r.id);

      const asRider = await dm(RIYA, conversationId);
      expect(asRider).toMatchObject({
        role: 'rider',
        other: { name: 'Kabir' },
        canReply: true,
        subject: {
          kind: 'ride',
          id: r.id,
          direction: 'leaving',
          destination: 'DLF Mall of India',
          departAt: r.departAt,
          seatsTotal: 3,
          seatsTaken: 1,
          status: 'open',
          request: { id: requestId, status: 'requested', declinedBecauseFull: false },
        },
      });
      expect(asRider.other).not.toHaveProperty('enrollment');
      const asOwner = await dm(KABIR, conversationId);
      expect(asOwner).toMatchObject({ role: 'organizer', other: { name: 'Riya' }, canReply: true });
      expect(asOwner.other).not.toHaveProperty('enrollment');
    });

    it('canReply: true while open; after full only for accepted riders (both sides)', async () => {
      const r = await create(KABIR, { seatsTotal: 2 });
      const waiting = await askAndGetRequest(RIYA, KABIR, r.id);
      const declined = await askAndGetRequest(AARAV, KABIR, r.id);
      const accepted = await askAndGetRequest(MEERA, KABIR, r.id);
      await decide(KABIR, declined.requestId, 'decline');

      // Open: everyone can still write, even the declined rider.
      for (const c of [waiting, declined, accepted]) {
        expect((await dm(KABIR, c.conversationId)).canReply).toBe(true);
        expect((await send(KABIR, c.conversationId)).status).toBe(201);
      }
      expect((await send(AARAV, declined.conversationId)).status).toBe(201);

      await decide(KABIR, accepted.requestId, 'accept'); // last seat: full

      for (const c of [waiting, declined]) {
        for (const as of [KABIR, c === waiting ? RIYA : AARAV]) {
          expect((await dm(as, c.conversationId)).canReply).toBe(false);
          const res = await send(as, c.conversationId);
          expect(res.status).toBe(409);
          expect(res.body.error).toEqual({ code: 'conflict', message: 'This ride is full. Only riders in it can still message.' });
        }
      }
      expect((await dm(MEERA, accepted.conversationId)).canReply).toBe(true);
      expect((await dm(KABIR, accepted.conversationId)).canReply).toBe(true);
      expect((await send(MEERA, accepted.conversationId)).status).toBe(201);
      expect((await send(KABIR, accepted.conversationId)).status).toBe(201);

      // The inbox says the same; old messages stay readable.
      const inbox = ((await h.get('/api/messages', KABIR)).body as Conversation[]).map((c) => [c.id, c.canReply] as const);
      expect(new Map(inbox)).toEqual(
        new Map([
          [waiting.conversationId, false],
          [declined.conversationId, false],
          [accepted.conversationId, true],
        ]),
      );
      expect((await h.get(`/api/messages/${waiting.conversationId}/messages`, RIYA)).status).toBe(200);
    });

    it('listing and match DMs can always reply', async () => {
      const listing = await h.post('/api/market/listings', AARAV, {
        title: 'Lamp',
        pricePaise: 100,
        category: 'Hostel',
        condition: 'Good',
        photoLabels: [],
      });
      const c = await h.post(`/api/market/listings/${listing.body.id}/conversation`, KABIR);
      expect((await dm(KABIR, c.body.conversationId)).canReply).toBe(true);
    });
  });
});
