import {
  conversation,
  notification,
  ride,
  rideChat,
  rideChatMessage,
  type Conversation,
  type Ride,
  type RideChat,
  type RideChatMessage,
} from '@circle/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { AARAV, createHarness, DEV, ISHAAN, KABIR, MEERA, RIYA, rideInput, type Harness } from '../../testing/harness';
import { RIDE_CHAT_HISTORY_MS, RIDE_LIST_GRACE_MS } from './upcoming';

const HOUR = 60 * 60 * 1000;
const UNKNOWN = '00000000-0000-4000-8000-000000000000';

/** Group chats, removing riders and the host leaving, end to end on the in-memory app. */
describe('ride group chat', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
  });

  const create = async (as: string, overrides: Record<string, unknown> = {}, inHours = 24) => {
    const res = await h.post('/api/rides', as, rideInput(h, overrides, inHours));
    expect(res.status).toBe(201);
    return ride.parse(res.body);
  };
  const get = async (as: string, id: string): Promise<Ride> => ride.parse((await h.get(`/api/rides/${id}`, as)).body);
  const dm = async (as: string, id: string): Promise<Conversation> => conversation.parse((await h.get(`/api/messages/${id}`, as)).body);
  const ask = (as: string, rideId: string) => h.post(`/api/rides/${rideId}/requests`, as);
  /** "Ask for a seat"; the request id as the host sees it in the DM. */
  const askAndGetRequest = async (rider: string, host: string, rideId: string) => {
    const res = await ask(rider, rideId);
    expect(res.status).toBe(200);
    const conversationId = res.body.conversationId as string;
    const c = await dm(host, conversationId);
    if (c.subject.kind !== 'ride' || !c.subject.request) throw new Error('no request in the DM');
    return { conversationId, requestId: c.subject.request.id };
  };
  const act = (as: string, requestId: string, action: 'accept' | 'decline' | 'withdraw' | 'remove') =>
    h.post(`/api/rides/requests/${requestId}/${action}`, as);
  const join = async (rider: string, host: string, rideId: string) => {
    const ids = await askAndGetRequest(rider, host, rideId);
    expect((await act(host, ids.requestId, 'accept')).status).toBe(204);
    return ids;
  };
  const leave = (as: string, rideId: string) => h.post(`/api/rides/${rideId}/leave`, as);
  const chat = async (as: string, rideId: string): Promise<RideChat> => {
    const res = await h.get(`/api/rides/${rideId}/chat`, as);
    expect(res.status).toBe(200);
    return rideChat.parse(res.body);
  };
  const chats = async (as: string): Promise<RideChat[]> => rideChat.array().parse((await h.get('/api/rides/chats', as)).body);
  const lines = async (as: string, rideId: string): Promise<RideChatMessage[]> => {
    const res = await h.get(`/api/rides/${rideId}/chat/messages`, as);
    expect(res.status).toBe(200);
    return rideChatMessage.array().parse(res.body);
  };
  const say = (as: string, rideId: string, text = 'On my way') => h.post(`/api/rides/${rideId}/chat/messages`, as, { text });
  const summary = (ls: RideChatMessage[]) => ls.map((m) => [m.kind, m.from, m.mine, m.text]);
  const setStatus = (rideId: string, to: Ride['status']) => h.repos.rides.withLockedRide(rideId, (r, tx) => tx.updateRideStatus(r.status, to));
  const bell = async (as: string) => notification.array().parse((await h.get('/api/notifications', as)).body);
  /** 404 on every group chat endpoint. */
  const expectNoChat = async (as: string, rideId: string) => {
    for (const res of [
      await h.get(`/api/rides/${rideId}/chat`, as),
      await h.get(`/api/rides/${rideId}/chat/messages`, as),
      await say(as, rideId),
    ]) {
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('not_found');
    }
  };

  describe('membership', () => {
    it('the host alone can open an empty chat', async () => {
      const r = await create(KABIR);
      const c = await chat(KABIR, r.id);
      expect(c).toEqual({
        rideId: r.id,
        ride: { direction: 'leaving', destination: 'IGI Airport, T3', departAt: r.departAt, seatsTotal: 4, seatsTaken: 1, status: 'open' },
        members: [{ name: 'Kabir', isOrganizer: true, isMe: true }],
        amHost: true,
        lastMessage: null,
        unread: 0,
        updatedAt: expect.any(String),
        canSend: true,
      });
      expect(await lines(KABIR, r.id)).toEqual([]);
      expect((await chats(KABIR)).map((x) => x.rideId)).toEqual([r.id]);
    });

    it('accepting a rider adds them (a joined line) and opens the chat to them', async () => {
      const r = await create(KABIR);
      const { requestId } = await askAndGetRequest(RIYA, KABIR, r.id);
      await expectNoChat(RIYA, r.id); // still waiting
      expect(await get(RIYA, r.id)).toMatchObject({ inGroupChat: false });

      expect((await act(KABIR, requestId, 'accept')).status).toBe(204);
      expect(await get(RIYA, r.id)).toMatchObject({ inGroupChat: true });
      expect(await get(KABIR, r.id)).toMatchObject({ inGroupChat: true });
      expect(await get(AARAV, r.id)).toMatchObject({ inGroupChat: false });
      expect(summary(await lines(RIYA, r.id))).toEqual([['joined', 'Riya', true, null]]);
      expect(summary(await lines(KABIR, r.id))).toEqual([['joined', 'Riya', false, null]]);

      const asRider = await chat(RIYA, r.id);
      expect(asRider).toMatchObject({
        amHost: false,
        ride: { seatsTaken: 2 },
        members: [
          { name: 'Kabir', isOrganizer: true, isMe: false },
          { name: 'Riya', isOrganizer: false, isMe: true },
        ],
      });
      // The request id (for "Remove") is the host's only.
      expect(asRider.members.every((m) => m.requestId === undefined)).toBe(true);
      expect((await chat(KABIR, r.id)).members).toEqual([
        { name: 'Kabir', isOrganizer: true, isMe: true },
        { name: 'Riya', isOrganizer: false, isMe: false, requestId },
      ]);
      expect((await get(KABIR, r.id)).members[1]).toEqual({ name: 'Riya', isOrganizer: false, isMe: false, requestId });
      expect((await get(RIYA, r.id)).members[1]).toEqual({ name: 'Riya', isOrganizer: false, isMe: true });
    });

    it('404 for anyone else: strangers, waiting, declined, withdrawn and left riders, unknown rides; 400 malformed', async () => {
      const r = await create(KABIR);
      await join(RIYA, KABIR, r.id);
      await askAndGetRequest(MEERA, KABIR, r.id); // waiting
      const declined = await askAndGetRequest(AARAV, KABIR, r.id);
      await act(KABIR, declined.requestId, 'decline');
      const withdrawn = await askAndGetRequest(DEV, KABIR, r.id);
      await act(DEV, withdrawn.requestId, 'withdraw');
      await join(ISHAAN, KABIR, r.id);
      expect((await leave(ISHAAN, r.id)).status).toBe(204);

      for (const as of [MEERA, AARAV, DEV, ISHAAN]) await expectNoChat(as, r.id);
      await expectNoChat(RIYA, UNKNOWN);
      expect((await h.get('/api/rides/nope/chat', RIYA)).status).toBe(400);
      expect((await h.get(`/api/rides/${r.id}/chat`)).status).toBe(401);
      expect(await chats(MEERA)).toEqual([]);
      expect(summary(await lines(RIYA, r.id))).toEqual([
        ['joined', 'Riya', true, null],
        ['joined', 'Ishaan', false, null],
        ['left', 'Ishaan', false, null],
      ]);
    });

    it('a cancelled ride has no chat, even for the host', async () => {
      const r = await create(KABIR);
      await join(RIYA, KABIR, r.id);
      await setStatus(r.id, 'cancelled');
      await expectNoChat(KABIR, r.id);
      await expectNoChat(RIYA, r.id);
      expect(await chats(KABIR)).toEqual([]);
      expect(await get(RIYA, r.id)).toMatchObject({ inGroupChat: false });
    });
  });

  describe('messages', () => {
    it('members write; lines show first names, mine, oldest first', async () => {
      const r = await create(KABIR);
      await join(RIYA, KABIR, r.id);
      const sent = await say(RIYA, r.id, '  Leaving from the main gate  ');
      expect(sent.status).toBe(201);
      expect(rideChatMessage.parse(sent.body)).toEqual({
        id: expect.any(String),
        rideId: r.id,
        kind: 'text',
        from: 'Riya',
        mine: true,
        text: 'Leaving from the main gate',
        sentAt: expect.any(String),
      });
      expect((await say(KABIR, r.id, 'See you')).status).toBe(201);
      expect(summary(await lines(KABIR, r.id))).toEqual([
        ['joined', 'Riya', false, null],
        ['text', 'Riya', false, 'Leaving from the main gate'],
        ['text', 'Kabir', true, 'See you'],
      ]);
    });

    it('400 for an empty or too long message', async () => {
      const r = await create(KABIR);
      for (const text of ['', '   ', 'x'.repeat(1001)]) {
        const res = await say(KABIR, r.id, text);
        expect(res.status).toBe(400);
      }
      expect((await h.post(`/api/rides/${r.id}/chat/messages`, KABIR, {})).status).toBe(400);
    });

    it('unread counts lines by others since my last read; opening the messages reads them', async () => {
      const r = await create(KABIR);
      await join(RIYA, KABIR, r.id);
      // Riya never opened it: every line by others (Kabir's) is unread; her own joined line isn't.
      await say(KABIR, r.id, 'Hi');
      await say(KABIR, r.id, 'Bags?');
      expect(await chat(RIYA, r.id)).toMatchObject({
        unread: 2,
        lastMessage: { kind: 'text', from: 'Kabir', mine: false, text: 'Bags?' },
      });
      expect((await chat(KABIR, r.id)).unread).toBe(1); // Riya's joined line
      await lines(RIYA, r.id);
      expect((await chat(RIYA, r.id)).unread).toBe(0);
      await say(RIYA, r.id, 'One bag');
      expect((await chat(RIYA, r.id)).unread).toBe(0); // mine don't count
      expect((await chat(KABIR, r.id)).unread).toBe(2);
      await lines(KABIR, r.id);
      expect((await chat(KABIR, r.id)).unread).toBe(0);
      await say(RIYA, r.id, 'Leaving now');
      expect((await chats(KABIR))[0]).toMatchObject({ unread: 1, lastMessage: { from: 'Riya', text: 'Leaving now' } });
    });

    it('lists my chats by latest activity, within a week of departure', async () => {
      const soon = await create(KABIR, {}, 2);
      const later = await create(AARAV, {}, 30);
      await join(RIYA, AARAV, later.id);
      const other = await create(MEERA, {}, 5); // not mine
      expect((await chats(RIYA)).map((c) => c.rideId)).toEqual([later.id]);
      await join(RIYA, KABIR, soon.id);
      expect((await chats(RIYA)).map((c) => c.rideId)).toEqual([soon.id, later.id]);
      await say(AARAV, later.id, 'Hello');
      const list = await chats(RIYA);
      expect(list.map((c) => c.rideId)).toEqual([later.id, soon.id]);
      expect(list.map((c) => c.rideId)).not.toContain(other.id);
      expect(list[0]!.updatedAt).toBe(list[0]!.lastMessage!.sentAt);

      // Read-only 2 h after departure; gone from the list a week after it.
      h.clock.advance(2 * HOUR + RIDE_LIST_GRACE_MS);
      expect((await chats(RIYA)).find((c) => c.rideId === soon.id)).toMatchObject({ canSend: false });
      h.clock.advance(RIDE_CHAT_HISTORY_MS - RIDE_LIST_GRACE_MS);
      expect((await chats(RIYA)).map((c) => c.rideId)).toEqual([later.id]);
      expect((await chat(RIYA, soon.id)).canSend).toBe(false); // still readable when opened directly
    });

    it('canSend: until 2 h after departure (closed included), then read-only (409) but readable', async () => {
      const r = await create(KABIR, {}, 1);
      await join(RIYA, KABIR, r.id);
      await setStatus(r.id, 'closed');
      expect((await chat(RIYA, r.id)).canSend).toBe(true);
      expect((await say(RIYA, r.id, 'Before')).status).toBe(201);
      h.clock.advance(HOUR + RIDE_LIST_GRACE_MS);
      expect((await chat(RIYA, r.id)).canSend).toBe(false);
      const res = await say(RIYA, r.id, 'After');
      expect(res.status).toBe(409);
      expect(res.body.error).toEqual({ code: 'conflict', message: 'This ride has left. The group chat is read-only now.' });
      expect(summary(await lines(KABIR, r.id)).map((l) => l[3])).toEqual([null, 'Before']);
    });

    it('completed rides are read-only', async () => {
      const r = await create(KABIR);
      await join(RIYA, KABIR, r.id);
      await setStatus(r.id, 'completed');
      expect((await chat(RIYA, r.id)).canSend).toBe(false);
      expect((await say(KABIR, r.id)).status).toBe(409);
    });
  });

  describe('remove', () => {
    it('the host removes a rider: seat freed (full → open), a removed line, the rider is out and hears it', async () => {
      const r = await create(KABIR, { seatsTotal: 3 });
      const riya = await join(RIYA, KABIR, r.id);
      await join(MEERA, KABIR, r.id);
      expect(await get(DEV, r.id)).toMatchObject({ status: 'full' });

      const res = await act(KABIR, riya.requestId, 'remove');
      expect(res.status).toBe(204);
      expect(res.text).toBe('');

      expect(await get(DEV, r.id)).toMatchObject({
        status: 'open',
        members: [
          { name: 'Kabir', isOrganizer: true },
          { name: 'Meera', isOrganizer: false },
        ],
      });
      expect(await get(RIYA, r.id)).toMatchObject({ myRequest: 'removed', inGroupChat: false, conversationId: riya.conversationId });
      expect((await h.get('/api/rides/mine', RIYA)).body).toEqual([]);
      await expectNoChat(RIYA, r.id);
      expect(summary(await lines(MEERA, r.id))).toEqual([
        ['joined', 'Riya', false, null],
        ['joined', 'Meera', true, null],
        ['removed', 'Riya', false, null],
      ]);
      expect((await dm(RIYA, riya.conversationId)).subject).toMatchObject({ request: { status: 'removed' } });
      expect((await bell(RIYA))[0]).toMatchObject({ kind: 'ride_removed', title: 'You were removed from a ride', href: `/messages/${riya.conversationId}` });

      // Never again: 403, even though the ride is open.
      const again = await ask(RIYA, r.id);
      expect(again.status).toBe(403);
      expect(again.body.error).toEqual({ code: 'forbidden', message: 'The host removed you from this ride' });
      expect(await get(RIYA, r.id)).toMatchObject({ myRequest: 'removed' });
      expect((await act(KABIR, riya.requestId, 'remove')).status).toBe(409); // final
    });

    it('a closed ride stays closed', async () => {
      const r = await create(KABIR);
      const riya = await join(RIYA, KABIR, r.id);
      await setStatus(r.id, 'closed');
      expect((await act(KABIR, riya.requestId, 'remove')).status).toBe(204);
      expect(await get(DEV, r.id)).toMatchObject({ status: 'closed' });
    });

    it('404 for anyone but the host (the rider included) and unknown ids; 409 unless accepted', async () => {
      const r = await create(KABIR);
      const riya = await join(RIYA, KABIR, r.id);
      const meera = await askAndGetRequest(MEERA, KABIR, r.id);
      for (const as of [RIYA, AARAV, MEERA]) {
        const res = await act(as, riya.requestId, 'remove');
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('not_found');
      }
      expect((await act(KABIR, UNKNOWN, 'remove')).status).toBe(404);
      expect((await act(KABIR, 'nope', 'remove')).status).toBe(400);
      expect((await act(KABIR, meera.requestId, 'remove')).status).toBe(409); // still waiting
      expect(await get(RIYA, r.id)).toMatchObject({ myRequest: 'accepted' });
    });

    it('409 once the ride has left, or is cancelled / completed', async () => {
      const soon = await create(KABIR, {}, 1);
      const riya = await join(RIYA, KABIR, soon.id);
      h.clock.advance(HOUR + 1000);
      const res = await act(KABIR, riya.requestId, 'remove');
      expect(res.status).toBe(409);
      expect(res.body.error).toEqual({ code: 'conflict', message: 'This ride has already left' });

      for (const status of ['cancelled', 'completed'] as const) {
        const r = await create(AARAV);
        const meera = await join(MEERA, AARAV, r.id);
        await setStatus(r.id, status);
        expect((await act(AARAV, meera.requestId, 'remove')).status).toBe(409);
      }
    });
  });

  describe('the host leaves', () => {
    it('with riders: the first accepted is the host now, waiting requests are declined, the old host is out', async () => {
      const r = await create(KABIR, { seatsTotal: 4 });
      const riya = await join(RIYA, KABIR, r.id);
      const meera = await join(MEERA, KABIR, r.id);
      const aarav = await askAndGetRequest(AARAV, KABIR, r.id);
      expect((await get(KABIR, r.id)).members.map((m) => m.name)).toEqual(['Kabir', 'Riya', 'Meera']);

      const res = await leave(KABIR, r.id);
      expect(res.status).toBe(204);

      // Riya hosts; Meera rides; Kabir is nobody here.
      expect(await get(RIYA, r.id)).toMatchObject({
        status: 'open',
        isMine: true,
        myRequest: 'none',
        conversationId: null,
        inGroupChat: true,
        members: [
          { name: 'Riya', isOrganizer: true, isMe: true },
          { name: 'Meera', isOrganizer: false, isMe: false, requestId: meera.requestId },
        ],
      });
      expect(await get(KABIR, r.id)).toMatchObject({ isMine: false, myRequest: 'none', conversationId: null, inGroupChat: false });
      expect(((await h.get('/api/rides/mine', KABIR)).body as Ride[]).map((x) => x.id)).toEqual([]);
      expect(((await h.get('/api/rides/mine', RIYA)).body as Ride[]).map((x) => [x.id, x.isMine])).toEqual([[r.id, true]]);
      await expectNoChat(KABIR, r.id);
      expect(await chat(RIYA, r.id)).toMatchObject({ amHost: true, ride: { seatsTaken: 2 } });
      expect(summary(await lines(MEERA, r.id))).toEqual([
        ['joined', 'Riya', false, null],
        ['joined', 'Meera', true, null],
        ['left', 'Kabir', false, null],
        ['host', 'Riya', false, null],
      ]);

      // Aarav was waiting: declined because the host left, rung through his DM with Kabir.
      expect(await get(AARAV, r.id)).toMatchObject({ myRequest: 'declined', conversationId: null });
      const oldDm = await dm(AARAV, aarav.conversationId);
      expect(oldDm.subject).toMatchObject({ request: { status: 'declined', declinedBecauseFull: false, declinedBecauseHostLeft: true } });
      expect((await bell(AARAV))[0]).toMatchObject({ kind: 'ride_declined', href: `/messages/${aarav.conversationId}` });
      // DMs with the former host are read-only for both sides (Riya's own too).
      for (const [as, cid] of [
        [AARAV, aarav.conversationId],
        [KABIR, aarav.conversationId],
        [RIYA, riya.conversationId],
        [KABIR, riya.conversationId],
        [MEERA, meera.conversationId],
      ] as const) {
        expect((await dm(as, cid)).canReply).toBe(false);
        const sent = await h.post(`/api/messages/${cid}/messages`, as, { text: 'Hi' });
        expect(sent.status).toBe(409);
        expect(sent.body.error.message).toBe('This ride has a new host. This chat is read-only now.');
      }

      // Asking again goes to Riya, in a new DM; she can accept him and remove Meera.
      const again = await askAndGetRequest(AARAV, RIYA, r.id);
      expect(again.conversationId).not.toBe(aarav.conversationId);
      expect(again.requestId).toBe(aarav.requestId);
      const newDm = await dm(AARAV, again.conversationId);
      expect(newDm).toMatchObject({ role: 'rider', other: { name: 'Riya' }, canReply: true, subject: { request: { status: 'requested' } } });
      expect(newDm.subject.kind === 'ride' && newDm.subject.request?.declinedBecauseHostLeft).toBeFalsy();
      expect(await get(AARAV, r.id)).toMatchObject({ myRequest: 'requested', conversationId: again.conversationId });
      expect((await bell(RIYA))[0]).toMatchObject({ kind: 'ride_request', href: `/messages/${again.conversationId}` });
      expect((await act(KABIR, again.requestId, 'accept')).status).toBe(404); // not the host any more
      expect((await act(KABIR, meera.requestId, 'remove')).status).toBe(404);
      expect((await act(RIYA, again.requestId, 'accept')).status).toBe(204);
      expect((await act(RIYA, meera.requestId, 'remove')).status).toBe(204);
      expect((await get(DEV, r.id)).members.map((m) => m.name)).toEqual(['Riya', 'Aarav']);
      expect((await dm(AARAV, again.conversationId)).canReply).toBe(true);
    });

    it('a full ride goes back to open (the new host took a rider seat); closed stays closed', async () => {
      const r = await create(KABIR, { seatsTotal: 2 });
      await join(RIYA, KABIR, r.id);
      expect(await get(DEV, r.id)).toMatchObject({ status: 'full' });
      expect((await leave(KABIR, r.id)).status).toBe(204);
      expect(await get(DEV, r.id)).toMatchObject({ status: 'open', members: [{ name: 'Riya', isOrganizer: true }] });

      const closed = await create(AARAV);
      await join(MEERA, AARAV, closed.id);
      await setStatus(closed.id, 'closed');
      expect((await leave(AARAV, closed.id)).status).toBe(204);
      expect(await get(DEV, closed.id)).toMatchObject({ status: 'closed', members: [{ name: 'Meera', isOrganizer: true }] });
    });

    it('alone: the ride is cancelled and hidden; waiting riders are declined', async () => {
      const r = await create(KABIR);
      const waiting = await askAndGetRequest(RIYA, KABIR, r.id);
      expect((await leave(KABIR, r.id)).status).toBe(204);
      expect(await get(KABIR, r.id)).toMatchObject({ status: 'cancelled', isMine: true, inGroupChat: false });
      expect(((await h.get('/api/rides', DEV)).body as Ride[]).map((x) => x.id)).not.toContain(r.id);
      expect((await h.get('/api/rides/mine', KABIR)).body).toEqual([]);
      await expectNoChat(KABIR, r.id);
      expect((await dm(RIYA, waiting.conversationId)).subject).toMatchObject({
        status: 'cancelled',
        request: { status: 'declined', declinedBecauseHostLeft: true },
      });
      expect((await bell(RIYA))[0]).toMatchObject({ kind: 'ride_declined', href: `/messages/${waiting.conversationId}` });
      expect((await ask(RIYA, r.id)).status).toBe(409);
      expect((await leave(KABIR, r.id)).status).toBe(409); // already cancelled
    });

    it('409 once the ride has left or is completed', async () => {
      const soon = await create(KABIR, {}, 1);
      await join(RIYA, KABIR, soon.id);
      h.clock.advance(HOUR + 1000);
      const res = await leave(KABIR, soon.id);
      expect(res.status).toBe(409);
      expect(res.body.error).toEqual({ code: 'conflict', message: 'This ride has already left' });
      expect(await get(RIYA, soon.id)).toMatchObject({ isMine: false, myRequest: 'accepted' });

      const done = await create(AARAV);
      await setStatus(done.id, 'completed');
      expect((await leave(AARAV, done.id)).status).toBe(409);
    });

    it('the old host may ask again like anyone; a former host who left again can ask again (promoted → requested)', async () => {
      const r = await create(KABIR);
      const riya = await join(RIYA, KABIR, r.id);
      expect((await leave(KABIR, r.id)).status).toBe(204); // Riya hosts

      // Kabir asks Riya: a new request and a new DM.
      const kabir = await askAndGetRequest(KABIR, RIYA, r.id);
      expect(await dm(KABIR, kabir.conversationId)).toMatchObject({ role: 'rider', other: { name: 'Riya' } });
      expect((await act(RIYA, kabir.requestId, 'accept')).status).toBe(204);
      expect((await leave(RIYA, r.id)).status).toBe(204); // Kabir hosts again (accepted first, and only)

      expect(await get(RIYA, r.id)).toMatchObject({ isMine: false, myRequest: 'none' });
      expect((await dm(RIYA, riya.conversationId)).subject).toMatchObject({ request: { status: 'promoted' } });
      // Riya asks again: her old request (promoted → requested) and her old DM with Kabir, writable again.
      const back = await askAndGetRequest(RIYA, KABIR, r.id);
      expect(back).toEqual(riya);
      expect((await dm(RIYA, riya.conversationId)).canReply).toBe(true);
      expect(summary(await lines(KABIR, r.id)).map(([kind, from]) => `${kind} ${from}`)).toEqual([
        'joined Riya',
        'left Kabir',
        'host Riya',
        'joined Kabir',
        'left Riya',
        'host Kabir',
      ]);
    });

    it('a rider still leaves as before (a left line), and accepts racing a host leave stay consistent', async () => {
      const r = await create(KABIR, { seatsTotal: 3 });
      await join(RIYA, KABIR, r.id);
      const meera = await askAndGetRequest(MEERA, KABIR, r.id);
      const [left, accepted] = await Promise.all([leave(KABIR, r.id), act(KABIR, meera.requestId, 'accept')]);
      expect(left.status).toBe(204);
      const after = await get(DEV, r.id);
      expect(after.members[0]).toMatchObject({ name: 'Riya', isOrganizer: true });
      if (accepted.status === 204) {
        expect(after.members.map((m) => m.name)).toEqual(['Riya', 'Meera']);
      } else {
        expect(accepted.status).toBe(404); // the host left first
        expect(await get(MEERA, r.id)).toMatchObject({ myRequest: 'declined' });
      }
    });
  });

  it('privacy: no author ids, account ids, enrollment numbers or emails anywhere in the chat', async () => {
    const r = await create(KABIR);
    await join(RIYA, KABIR, r.id);
    await join(MEERA, KABIR, r.id);
    await say(MEERA, r.id, 'Hi all');
    const bodies = [
      (await h.get(`/api/rides/${r.id}/chat`, KABIR)).text,
      (await h.get(`/api/rides/${r.id}/chat`, RIYA)).text,
      (await h.get(`/api/rides/${r.id}/chat/messages`, RIYA)).text,
      (await h.get('/api/rides/chats', MEERA)).text,
    ];
    const all = bodies.join('\n');
    expect(all).toContain('Meera');
    expect(all).not.toMatch(/[A-Z]\d{2}[A-Z]{3,5}\d{4}/);
    expect(all).not.toMatch(/@/);
    expect(all).not.toMatch(/enrollment|authorId|author_id|accountId/i);
    for (const id of [...h.authorIds, ...h.accountIds]) expect(all).not.toContain(id);
    // Full names never: first names only.
    expect(all).not.toMatch(/Kapoor|Iyer/);
    const keys = Object.keys(JSON.parse(bodies[2]!)[0]).sort();
    expect(keys).toEqual(['from', 'id', 'kind', 'mine', 'rideId', 'sentAt', 'text']);
  });
});
