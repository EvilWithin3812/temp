import { conversation, ride, rideChat, rideChatMessage, type Ride } from '@circle/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDev } from '../src/db/devSeed';
import { createHarness, NOW, PUBLIC_ORIGIN, type Harness } from './harness';

/** Rides end to end on Postgres: identity through circle_identity, content through circle_content. */
let h: Harness;
beforeAll(async () => {
  h = await createHarness({ authMode: 'dev' });
});
beforeEach(() => h.reset());
afterAll(() => h.close());

const KABIR = 'E23BBAU0107';
const AARAV = 'E22CSEU0451';
const MEERA = 'E21ECEU0213';
const RIYA = 'E24BBAU0332';
const DEV = 'E23MECU0118';
const ISHAAN = 'E25CSEU0907';

const as = (enrollment: string) => ({ 'X-Dev-User': enrollment, Origin: PUBLIC_ORIGIN });
const HOUR = 60 * 60 * 1000;
const input = (overrides: Record<string, unknown> = {}) => ({
  direction: 'leaving',
  destination: 'IGI Airport, T3',
  departAt: new Date(NOW.getTime() + 24 * HOUR).toISOString(),
  seatsTotal: 4,
  ...overrides,
});

const create = async (who: string, overrides: Record<string, unknown> = {}) => {
  const res = await h.post('/api/rides').set(as(who)).send(input(overrides));
  expect(res.status).toBe(201);
  return ride.parse(res.body);
};
const list = async (who: string) => ((await h.get('/api/rides').set(as(who))).body as Ride[]).map((r) => ride.parse(r));
const getRide = async (who: string, id: string) => ride.parse((await h.get(`/api/rides/${id}`).set(as(who))).body);
const dm = async (who: string, conversationId: string) =>
  conversation.parse((await h.get(`/api/messages/${conversationId}`).set(as(who))).body);
/** "Ask for a seat", then the request id as the owner sees it in the DM. */
const ask = async (rider: string, owner: string, rideId: string) => {
  const res = await h.post(`/api/rides/${rideId}/requests`).set(as(rider));
  expect(res.status).toBe(200);
  const conversationId = res.body.conversationId as string;
  const c = await dm(owner, conversationId);
  if (c.subject.kind !== 'ride' || !c.subject.request) throw new Error('no request in the DM');
  return { conversationId, requestId: c.subject.request.id };
};
const decide = (who: string, requestId: string, action: 'accept' | 'decline' | 'withdraw') =>
  h.post(`/api/rides/requests/${requestId}/${action}`).set(as(who));

async function seedAccounts() {
  await seedDev(h.repos, h.services, () => NOW);
  // Start from no rides (or matches), so each test sees only its own.
  await h.ownerPool.query(
    `TRUNCATE content.notifications, content.dm_hidden, content.dm_reads, content.dm_messages, content.dm_conversations, content.match_chat_reads, content.match_chat_messages, content.match_requests, content.matches,
              content.ride_chat_reads, content.ride_chat_messages, content.ride_requests, content.rides`,
  );
}

describe('Rides on Postgres', () => {
  it('the dev seed creates the four rides, the requests and the DMs', async () => {
    await seedDev(h.repos, h.services, () => NOW);
    const rides = await list(AARAV);
    expect(rides.map((r) => [r.destination, r.seatsTotal, r.status, r.members.map((m) => m.name)])).toEqual([
      ['Knowledge Park II Metro', 3, 'open', ['Meera']],
      ['New Delhi Railway Stn', 2, 'full', ['Ishaan', 'Dev']],
      ['IGI Airport, T3', 4, 'open', ['Aarav']],
      ['DLF Mall of India', 4, 'open', ['Kabir']],
    ]);
    const kabirs = ((await h.get('/api/messages').set(as(KABIR))).body as unknown[]).map((c) => conversation.parse(c));
    expect(kabirs.find((c) => c.subject.kind === 'ride')).toMatchObject({
      role: 'organizer',
      other: { name: 'Riya' },
      subject: { kind: 'ride', destination: 'DLF Mall of India', request: { status: 'requested' } },
      lastMessage: { text: "Hi! Can I take a seat? I'll split the fare.", mine: false },
      unread: 1,
      canReply: true,
    });
    const meeras = ((await h.get('/api/messages').set(as(MEERA))).body as unknown[]).map((c) => conversation.parse(c));
    expect(meeras.find((c) => c.subject.kind === 'ride')).toMatchObject({
      role: 'rider',
      other: { name: 'Ishaan' },
      subject: { status: 'full', request: { status: 'declined', declinedBecauseFull: true } },
      canReply: false,
    });
  });

  it('serves the seat flow end to end', async () => {
    await seedAccounts();
    const r = await create(KABIR, { seatsTotal: 3, note: 'Small bags only.' });
    const { conversationId, requestId } = await ask(RIYA, KABIR, r.id);
    expect((await h.post(`/api/rides/${r.id}/requests`).set(as(RIYA))).body.conversationId).toBe(conversationId);
    expect(await getRide(RIYA, r.id)).toMatchObject({ myRequest: 'requested', conversationId, note: 'Small bags only.' });
    expect((await h.post(`/api/rides/${r.id}/requests`).set(as(KABIR))).status).toBe(403);

    expect((await decide(AARAV, requestId, 'accept')).status).toBe(404);
    expect((await decide(KABIR, requestId, 'decline')).status).toBe(204);
    expect((await h.post(`/api/rides/${r.id}/requests`).set(as(RIYA))).status).toBe(200); // ask again
    expect((await decide(RIYA, requestId, 'withdraw')).status).toBe(204);
    expect((await decide(RIYA, requestId, 'withdraw')).status).toBe(409);
    expect((await h.post(`/api/rides/${r.id}/requests`).set(as(RIYA))).status).toBe(200);
    expect((await decide(KABIR, requestId, 'accept')).status).toBe(204);

    expect(await getRide(DEV, r.id)).toMatchObject({
      status: 'open',
      members: [
        { name: 'Kabir', isOrganizer: true },
        { name: 'Riya', isOrganizer: false },
      ],
    });
    const mine = (await h.get('/api/rides/mine').set(as(RIYA))).body as Ride[];
    expect(mine.map((x) => [x.id, x.myRequest])).toEqual([[r.id, 'accepted']]);

    // Last seat: full; Aarav was waiting and is declined; nobody new can ask; DMs follow canReply.
    const waiting = await ask(AARAV, KABIR, r.id);
    const last = await ask(MEERA, KABIR, r.id);
    expect((await decide(KABIR, last.requestId, 'accept')).status).toBe(204);
    expect(await getRide(DEV, r.id)).toMatchObject({ status: 'full' });
    expect(await getRide(AARAV, r.id)).toMatchObject({ myRequest: 'declined' });
    const refused = await h.post(`/api/rides/${r.id}/requests`).set(as(DEV));
    expect(refused.status).toBe(409);
    expect((await h.get('/api/messages').set(as(DEV))).body).toEqual([]);

    const blocked = await h.post(`/api/messages/${waiting.conversationId}/messages`).set(as(KABIR)).send({ text: 'Sorry!' });
    expect(blocked.status).toBe(409);
    expect((await h.post(`/api/messages/${waiting.conversationId}/messages`).set(as(AARAV)).send({ text: 'Hi' })).status).toBe(409);
    expect((await h.post(`/api/messages/${last.conversationId}/messages`).set(as(MEERA)).send({ text: 'See you' })).status).toBe(201);
    expect((await dm(AARAV, waiting.conversationId)).subject).toMatchObject({
      seatsTaken: 3,
      request: { status: 'declined', declinedBecauseFull: true },
    });
  });

  it('concurrent accepts for the last seat: only one wins, the rest are auto-declined (row lock)', async () => {
    await seedAccounts();
    const r = await create(KABIR, { seatsTotal: 3 });
    const first = await ask(ISHAAN, KABIR, r.id);
    expect((await decide(KABIR, first.requestId, 'accept')).status).toBe(204);
    const contenders = [await ask(RIYA, KABIR, r.id), await ask(MEERA, KABIR, r.id), await ask(AARAV, KABIR, r.id)];
    const bystander = await ask(DEV, KABIR, r.id);

    const results = await Promise.all(contenders.map((c) => decide(KABIR, c.requestId, 'accept')));
    expect(results.map((x) => x.status).sort()).toEqual([204, 409, 409]);
    expect(await getRide(DEV, r.id)).toMatchObject({ status: 'full' });

    const { rows } = await h.ownerPool.query<{ status: string; declined_because_full: boolean; n: number }>(
      `SELECT status, declined_because_full, count(*)::int AS n FROM content.ride_requests
       WHERE ride_id = $1 GROUP BY 1, 2 ORDER BY 1, 2`,
      [r.id],
    );
    expect(rows).toEqual([
      { status: 'accepted', declined_because_full: false, n: 2 },
      { status: 'declined', declined_because_full: true, n: 3 },
    ]);
    expect((await dm(DEV, bystander.conversationId)).canReply).toBe(false);
  });

  it('leave on Postgres: frees the seat, full → open, the auto-declined rider can ask again', async () => {
    await seedAccounts();
    const r = await create(KABIR, { seatsTotal: 3 });
    const riya = await ask(RIYA, KABIR, r.id);
    expect((await decide(KABIR, riya.requestId, 'accept')).status).toBe(204);
    const waiting = await ask(AARAV, KABIR, r.id);
    const meera = await ask(MEERA, KABIR, r.id);
    expect((await decide(KABIR, meera.requestId, 'accept')).status).toBe(204);
    expect(await getRide(DEV, r.id)).toMatchObject({ status: 'full' });

    expect((await h.post(`/api/rides/${r.id}/leave`).set(as(AARAV))).status).toBe(409); // declined, not accepted
    const left = await h.post(`/api/rides/${r.id}/leave`).set(as(RIYA));
    expect(left.status).toBe(204);

    expect(await getRide(DEV, r.id)).toMatchObject({
      status: 'open',
      members: [
        { name: 'Kabir', isOrganizer: true },
        { name: 'Meera', isOrganizer: false },
      ],
    });
    expect(await getRide(RIYA, r.id)).toMatchObject({ myRequest: 'none' });
    expect((await h.get('/api/rides/mine').set(as(RIYA))).body).toEqual([]);
    expect(await dm(RIYA, riya.conversationId)).toMatchObject({ canReply: true, subject: { request: { status: 'left' } } });
    const aarav = await dm(AARAV, waiting.conversationId);
    expect(aarav).toMatchObject({ canReply: true, subject: { status: 'open', request: { status: 'declined', declinedBecauseFull: true } } });

    const { rows } = await h.ownerPool.query<{ status: string; declined_because_full: boolean; decided_at: Date | null }>(
      'SELECT status, declined_because_full, decided_at FROM content.ride_requests WHERE id = $1',
      [riya.requestId],
    );
    expect(rows).toEqual([{ status: 'left', declined_because_full: false, decided_at: expect.any(Date) }]);

    // Aarav asks again and takes the freed seat; Riya can ask again too, but it's full by then.
    expect((await h.post(`/api/rides/${r.id}/requests`).set(as(AARAV))).status).toBe(200);
    expect((await decide(KABIR, waiting.requestId, 'accept')).status).toBe(204);
    expect(await getRide(DEV, r.id)).toMatchObject({ status: 'full' });
    expect((await h.post(`/api/rides/${r.id}/requests`).set(as(RIYA))).status).toBe(409);
  });

  it('a leave and accepts racing for the same seats never overfill the ride (row lock)', async () => {
    await seedAccounts();
    for (let round = 0; round < 3; round++) {
      await h.ownerPool.query('TRUNCATE content.notifications, content.dm_hidden, content.dm_reads, content.dm_messages, content.dm_conversations, content.ride_chat_reads, content.ride_chat_messages, content.ride_requests, content.rides');
      const r = await create(KABIR, { seatsTotal: 3 });
      const leaver = await ask(RIYA, KABIR, r.id);
      expect((await decide(KABIR, leaver.requestId, 'accept')).status).toBe(204);
      const b = await ask(MEERA, KABIR, r.id);
      const c = await ask(AARAV, KABIR, r.id);
      const d = await ask(DEV, KABIR, r.id);

      const [leave, ...accepts] = await Promise.all([
        h.post(`/api/rides/${r.id}/leave`).set(as(RIYA)),
        decide(KABIR, b.requestId, 'accept'),
        decide(KABIR, c.requestId, 'accept'),
        decide(KABIR, d.requestId, 'accept'),
      ]);
      expect(leave!.status).toBe(204);
      expect(accepts.every((x) => x.status === 204 || x.status === 409)).toBe(true);

      const { rows } = await h.ownerPool.query<{ accepted: number; status: string }>(
        `SELECT (SELECT count(*)::int FROM content.ride_requests q WHERE q.ride_id = r.id AND q.status = 'accepted') AS accepted,
                r.status
         FROM content.rides r WHERE r.id = $1`,
        [r.id],
      );
      const { accepted, status } = rows[0]!;
      expect(1 + accepted).toBeLessThanOrEqual(3); // owner + riders never exceed seatsTotal
      expect(status).toBe(1 + accepted === 3 ? 'full' : 'open');
      expect(accepted).toBe(accepts.filter((x) => x.status === 204).length);
    }
  });

  it('content rows carry author ids only, and every one maps to an author link', async () => {
    await seedAccounts();
    const r = await create(KABIR);
    const { conversationId, requestId } = await ask(RIYA, KABIR, r.id);
    await h.post(`/api/messages/${conversationId}/messages`).set(as(RIYA)).send({ text: 'Hi' }).expect(201);
    await h.get(`/api/messages/${conversationId}/messages`).set(as(KABIR)).expect(200);
    expect((await decide(KABIR, requestId, 'accept')).status).toBe(204);
    await h.post(`/api/rides/${r.id}/chat/messages`).set(as(RIYA)).send({ text: 'On my way' }).expect(201);
    await h.get(`/api/rides/${r.id}/chat/messages`).set(as(KABIR)).expect(200);

    const author = async (enrollment: string) =>
      (
        await h.ownerPool.query(
          `SELECT l.author_id, a.id AS account_id FROM identity.accounts a JOIN identity.author_links l ON l.account_id = a.id
           WHERE a.enrollment = $1`,
          [enrollment],
        )
      ).rows[0] as { author_id: string; account_id: string };
    const [kabir, riya] = [await author(KABIR), await author(RIYA)];
    const q = async (sql: string) => (await h.ownerPool.query(sql)).rows;

    expect(await q('SELECT owner_author_id FROM content.rides')).toEqual([{ owner_author_id: kabir.author_id }]);
    expect(await q('SELECT rider_author_id, status FROM content.ride_requests')).toEqual([
      { rider_author_id: riya.author_id, status: 'accepted' },
    ]);
    expect(
      await q('SELECT subject_kind, listing_id, match_id, ride_id, starter_author_id, owner_author_id FROM content.dm_conversations'),
    ).toEqual([
      {
        subject_kind: 'ride',
        listing_id: null,
        match_id: null,
        ride_id: r.id,
        starter_author_id: riya.author_id,
        owner_author_id: kabir.author_id,
      },
    ]);

    const dump = await h.ownerPool.query(
      `SELECT row_to_json(x)::text AS j FROM content.rides x
       UNION ALL SELECT row_to_json(r)::text FROM content.ride_requests r
       UNION ALL SELECT row_to_json(c)::text FROM content.dm_conversations c
       UNION ALL SELECT row_to_json(m)::text FROM content.dm_messages m
       UNION ALL SELECT row_to_json(d)::text FROM content.dm_reads d
       UNION ALL SELECT row_to_json(g)::text FROM content.ride_chat_messages g
       UNION ALL SELECT row_to_json(gr)::text FROM content.ride_chat_reads gr`,
    );
    const all = dump.rows.map((row) => row.j as string).join('\n');
    expect(await q('SELECT author_id, kind, text FROM content.ride_chat_messages ORDER BY sent_at')).toEqual([
      { author_id: riya.author_id, kind: 'joined', text: null },
      { author_id: riya.author_id, kind: 'text', text: 'On my way' },
    ]);
    expect(await q('SELECT author_id FROM content.ride_chat_reads')).toEqual([{ author_id: kabir.author_id }]);
    expect(all).not.toContain(kabir.account_id);
    expect(all).not.toContain(riya.account_id);
    expect(all).not.toMatch(/[A-Z]\d{2}[A-Z]{3,5}\d{4}/);
  });

  it('one ride DM per (ride, rider), even under parallel "Ask for a seat"', async () => {
    await seedAccounts();
    const r = await create(KABIR);
    const results = await Promise.all([1, 2, 3].map(() => h.post(`/api/rides/${r.id}/requests`).set(as(RIYA))));
    expect(results.map((x) => x.status)).toEqual([200, 200, 200]);
    expect(new Set(results.map((x) => x.body.conversationId as string)).size).toBe(1);
    const { rows } = await h.ownerPool.query('SELECT count(*)::int AS n FROM content.ride_requests');
    expect(rows[0].n).toBe(1);
  });

  describe('group chat, removal and the host leaving', () => {
    const tick = () => h.clock.advance(1000);
    const join = async (rider: string, host: string, rideId: string) => {
      tick();
      const ids = await ask(rider, host, rideId);
      expect((await decide(host, ids.requestId, 'accept')).status).toBe(204);
      return ids;
    };
    const say = (who: string, rideId: string, text: string) => {
      tick();
      return h.post(`/api/rides/${rideId}/chat/messages`).set(as(who)).send({ text });
    };
    const chatOf = async (who: string, rideId: string) => rideChat.parse((await h.get(`/api/rides/${rideId}/chat`).set(as(who)).expect(200)).body);
    const linesOf = async (who: string, rideId: string) =>
      rideChatMessage.array().parse((await h.get(`/api/rides/${rideId}/chat/messages`).set(as(who)).expect(200)).body);
    const authorOf = async (enrollment: string) =>
      (
        await h.ownerPool.query<{ author_id: string }>(
          `SELECT l.author_id FROM identity.accounts a JOIN identity.author_links l ON l.account_id = a.id WHERE a.enrollment = $1`,
          [enrollment],
        )
      ).rows[0]!.author_id;

    it('lines, unread and the read cursor', async () => {
      await seedAccounts();
      const r = await create(KABIR);
      await join(RIYA, KABIR, r.id);
      expect((await say(RIYA, r.id, 'On my way')).status).toBe(201);
      expect((await say(KABIR, r.id, 'Gate 2')).status).toBe(201);
      expect(await chatOf(RIYA, r.id)).toMatchObject({ unread: 1, lastMessage: { from: 'Kabir', text: 'Gate 2', mine: false }, canSend: true });
      expect(await chatOf(KABIR, r.id)).toMatchObject({ unread: 2, amHost: true });
      expect((await linesOf(KABIR, r.id)).map((m) => [m.kind, m.from, m.mine, m.text])).toEqual([
        ['joined', 'Riya', false, null],
        ['text', 'Riya', false, 'On my way'],
        ['text', 'Kabir', true, 'Gate 2'],
      ]);
      expect((await chatOf(KABIR, r.id)).unread).toBe(0);
      // The cursor only moves forward (an older read can't move it back).
      await h.repos.rides.advanceChatRead(r.id, await authorOf(KABIR), new Date(0));
      expect((await chatOf(KABIR, r.id)).unread).toBe(0);
      await say(RIYA, r.id, 'Here');
      const [listed] = rideChat.array().parse((await h.get('/api/rides/chats').set(as(KABIR)).expect(200)).body);
      expect(listed).toMatchObject({ rideId: r.id, unread: 1, lastMessage: { text: 'Here' } });
      expect((await h.get(`/api/rides/${r.id}/chat`).set(as(AARAV))).status).toBe(404);
      expect((await say(AARAV, r.id, 'Hi')).status).toBe(404);
      const { rows } = await h.ownerPool.query('SELECT count(*)::int AS n FROM content.ride_chat_messages');
      expect(rows[0].n).toBe(4);
    });

    it('remove: accepted → removed, full → open, a removed line, no asking again', async () => {
      await seedAccounts();
      const r = await create(KABIR, { seatsTotal: 2 });
      const riya = await join(RIYA, KABIR, r.id);
      expect(await getRide(DEV, r.id)).toMatchObject({ status: 'full' });
      tick();
      expect((await h.post(`/api/rides/requests/${riya.requestId}/remove`).set(as(RIYA))).status).toBe(404);
      expect((await h.post(`/api/rides/requests/${riya.requestId}/remove`).set(as(KABIR))).status).toBe(204);
      expect(await getRide(RIYA, r.id)).toMatchObject({ status: 'open', myRequest: 'removed', inGroupChat: false });
      expect((await h.post(`/api/rides/${r.id}/requests`).set(as(RIYA))).status).toBe(403);
      expect((await h.get(`/api/rides/${r.id}/chat`).set(as(RIYA))).status).toBe(404);
      const { rows } = await h.ownerPool.query(
        `SELECT (SELECT status FROM content.ride_requests WHERE id = $1) AS status,
                (SELECT array_agg(kind ORDER BY sent_at) FROM content.ride_chat_messages WHERE ride_id = $2) AS kinds`,
        [riya.requestId, r.id],
      );
      expect(rows[0]).toEqual({ status: 'removed', kinds: ['joined', 'removed'] });
    });

    it('the host leaves: one transaction hands the ride over, declines the waiting, and a new DM goes to the new host', async () => {
      await seedAccounts();
      const r = await create(KABIR, { seatsTotal: 3 });
      const riya = await join(RIYA, KABIR, r.id);
      await join(MEERA, KABIR, r.id); // full: nobody waiting
      expect(await getRide(DEV, r.id)).toMatchObject({ status: 'full' });
      // Plant a waiting request (the ride is full, so asking would be refused) to see it declined.
      const aaravAuthor = await authorOf(AARAV);
      await h.ownerPool.query(`INSERT INTO content.ride_requests (ride_id, rider_author_id) VALUES ($1, $2)`, [r.id, aaravAuthor]);
      tick();
      expect((await h.post(`/api/rides/${r.id}/leave`).set(as(KABIR))).status).toBe(204);

      const [kabirAuthor, riyaAuthor, meeraAuthor] = [await authorOf(KABIR), await authorOf(RIYA), await authorOf(MEERA)];
      const ridesRow = await h.ownerPool.query('SELECT owner_author_id, status FROM content.rides WHERE id = $1', [r.id]);
      expect(ridesRow.rows).toEqual([{ owner_author_id: riyaAuthor, status: 'open' }]);
      const requests = await h.ownerPool.query(
        `SELECT rider_author_id, status, declined_because_full, declined_because_host_left FROM content.ride_requests
         WHERE ride_id = $1 ORDER BY status`,
        [r.id],
      );
      expect(requests.rows).toEqual([
        { rider_author_id: meeraAuthor, status: 'accepted', declined_because_full: false, declined_because_host_left: false },
        { rider_author_id: aaravAuthor, status: 'declined', declined_because_full: false, declined_because_host_left: true },
        { rider_author_id: riyaAuthor, status: 'promoted', declined_because_full: false, declined_because_host_left: false },
      ]);
      expect((await linesOf(MEERA, r.id)).map((m) => `${m.kind} ${m.from}`)).toEqual([
        'joined Riya',
        'joined Meera',
        'left Kabir',
        'host Riya',
      ]);
      expect((await h.get(`/api/rides/${r.id}/chat`).set(as(KABIR))).status).toBe(404);
      expect(await dm(RIYA, riya.conversationId)).toMatchObject({ canReply: false });

      // Aarav asks again (three tabs at once): one new DM, with Riya, beside his old one with Kabir.
      tick();
      const results = await Promise.all([1, 2, 3].map(() => h.post(`/api/rides/${r.id}/requests`).set(as(AARAV))));
      expect(results.map((x) => x.status)).toEqual([200, 200, 200]);
      const ids = new Set(results.map((x) => x.body.conversationId as string));
      expect(ids.size).toBe(1);
      const dms = await h.ownerPool.query<{ owner_author_id: string }>(
        `SELECT owner_author_id FROM content.dm_conversations WHERE ride_id = $1 AND starter_author_id = $2 ORDER BY created_at`,
        [r.id, aaravAuthor],
      );
      expect(dms.rows.map((d) => d.owner_author_id)).toEqual([riyaAuthor]); // his planted request had no DM with Kabir
      const newDm = await dm(AARAV, [...ids][0]!);
      expect(newDm).toMatchObject({ other: { name: 'Riya' }, canReply: true, subject: { request: { status: 'requested' } } });

      // Kabir asks Riya for a seat: his own new DM, as a rider.
      const kabir = await ask(KABIR, RIYA, r.id);
      expect(await dm(KABIR, kabir.conversationId)).toMatchObject({ role: 'rider', other: { name: 'Riya' } });
      const kabirDms = await h.ownerPool.query(
        'SELECT starter_author_id, owner_author_id FROM content.dm_conversations WHERE ride_id = $1 AND starter_author_id = $2',
        [r.id, kabirAuthor],
      );
      expect(kabirDms.rows).toEqual([{ starter_author_id: kabirAuthor, owner_author_id: riyaAuthor }]);
    });

    it('a rider with DMs with two hosts keeps both (unique per ride, rider and host)', async () => {
      await seedAccounts();
      const r = await create(KABIR);
      await join(RIYA, KABIR, r.id);
      const first = await ask(AARAV, KABIR, r.id);
      tick();
      expect((await h.post(`/api/rides/${r.id}/leave`).set(as(KABIR))).status).toBe(204);
      tick();
      const second = await ask(AARAV, RIYA, r.id);
      expect(second.conversationId).not.toBe(first.conversationId);
      expect(second.requestId).toBe(first.requestId);
      expect(await getRide(AARAV, r.id)).toMatchObject({ conversationId: second.conversationId, myRequest: 'requested' });
      expect(await dm(AARAV, first.conversationId)).toMatchObject({ canReply: false, other: { name: 'Kabir' } });
      const inbox = ((await h.get('/api/messages').set(as(AARAV))).body as unknown[]).map((c) => conversation.parse(c));
      expect(inbox.map((c) => c.id).sort()).toEqual([first.conversationId, second.conversationId].sort());
    });

    it('the host leaving alone cancels the ride', async () => {
      await seedAccounts();
      const r = await create(KABIR);
      const waiting = await ask(RIYA, KABIR, r.id);
      tick();
      expect((await h.post(`/api/rides/${r.id}/leave`).set(as(KABIR))).status).toBe(204);
      const { rows } = await h.ownerPool.query(
        `SELECT r.status, q.status AS request, q.declined_because_host_left
         FROM content.rides r JOIN content.ride_requests q ON q.ride_id = r.id WHERE r.id = $1`,
        [r.id],
      );
      expect(rows).toEqual([{ status: 'cancelled', request: 'declined', declined_because_host_left: true }]);
      expect(await list(DEV)).toEqual([]);
      expect((await h.get(`/api/rides/${r.id}/chat`).set(as(KABIR))).status).toBe(404);
      expect((await dm(RIYA, waiting.conversationId)).subject).toMatchObject({ request: { declinedBecauseHostLeft: true } });
    });

    it('a host leave racing accepts and a rider leave stays consistent (row lock)', async () => {
      await seedAccounts();
      for (let round = 0; round < 3; round++) {
        await h.ownerPool.query(
          'TRUNCATE content.notifications, content.dm_hidden, content.dm_reads, content.dm_messages, content.dm_conversations, content.ride_chat_reads, content.ride_chat_messages, content.ride_requests, content.rides',
        );
        const r = await create(KABIR, { seatsTotal: 4 });
        await join(RIYA, KABIR, r.id);
        await join(ISHAAN, KABIR, r.id);
        tick();
        const b = await ask(MEERA, KABIR, r.id);
        const c = await ask(AARAV, KABIR, r.id);
        tick();
        const [hostLeft, riderLeft, ...accepts] = await Promise.all([
          h.post(`/api/rides/${r.id}/leave`).set(as(KABIR)),
          // Ishaan (accepted second) leaves as a rider; Riya (accepted first) is the next host.
          h.post(`/api/rides/${r.id}/leave`).set(as(ISHAAN)),
          decide(KABIR, b.requestId, 'accept'),
          decide(KABIR, c.requestId, 'accept'),
        ]);
        expect(hostLeft!.status).toBe(204);
        expect(riderLeft!.status).toBe(204);
        expect(accepts.every((x) => x.status === 204 || x.status === 404)).toBe(true);

        const { rows } = await h.ownerPool.query<{ owner: string; status: string; accepted: number; promoted: number; hosts: number }>(
          `SELECT r.owner_author_id AS owner, r.status,
                  (SELECT count(*)::int FROM content.ride_requests q WHERE q.ride_id = r.id AND q.status = 'accepted') AS accepted,
                  (SELECT count(*)::int FROM content.ride_requests q WHERE q.ride_id = r.id AND q.status = 'promoted') AS promoted,
                  (SELECT count(*)::int FROM content.ride_chat_messages m WHERE m.ride_id = r.id AND m.kind = 'host') AS hosts
           FROM content.rides r WHERE r.id = $1`,
          [r.id],
        );
        const row = rows[0]!;
        expect(row.promoted).toBe(1);
        expect(row.hosts).toBe(1);
        expect(row.owner).toBe(await authorOf(RIYA));
        expect(1 + row.accepted).toBeLessThanOrEqual(4);
        expect(row.status).toBe(1 + row.accepted === 4 ? 'full' : 'open');
        // The new host holds no accepted seat of their own.
        const own = await h.ownerPool.query(
          `SELECT status FROM content.ride_requests WHERE ride_id = $1 AND rider_author_id = $2`,
          [r.id, row.owner],
        );
        expect(own.rows).toEqual([{ status: 'promoted' }]);
      }
    });
  });
});

