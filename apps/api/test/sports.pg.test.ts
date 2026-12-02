import { conversation, match, type Match } from '@circle/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDev } from '../src/db/devSeed';
import { createHarness, NOW, PUBLIC_ORIGIN, type Harness } from './harness';

/** Sports end to end on Postgres: identity through circle_identity, content through circle_content. */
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

const as = (enrollment: string) => ({ 'X-Dev-User': enrollment, Origin: PUBLIC_ORIGIN });
const HOUR = 60 * 60 * 1000;
const input = (overrides: Record<string, unknown> = {}) => ({
  sport: 'Badminton',
  startsAt: new Date(NOW.getTime() + 24 * HOUR).toISOString(),
  playersTotal: 4,
  playersAlreadyIn: 2,
  ...overrides,
});

const create = async (who: string, overrides: Record<string, unknown> = {}) => {
  const res = await h.post('/api/sports/matches').set(as(who)).send(input(overrides));
  expect(res.status).toBe(201);
  return match.parse(res.body);
};
const list = async (who: string) =>
  ((await h.get('/api/sports/matches').set(as(who))).body as Match[]).map((m) => match.parse(m));
/** "I'm in", then the request id as the organizer sees it in the DM. */
const join = async (player: string, organizer: string, matchId: string) => {
  const res = await h.post(`/api/sports/matches/${matchId}/requests`).set(as(player));
  expect(res.status).toBe(200);
  const conversationId = res.body.conversationId as string;
  const c = conversation.parse((await h.get(`/api/messages/${conversationId}`).set(as(organizer))).body);
  if (c.subject.kind !== 'match' || !c.subject.request) throw new Error('no request in the DM');
  return { conversationId, requestId: c.subject.request.id };
};
const decide = (who: string, requestId: string, action: 'accept' | 'decline' | 'withdraw') =>
  h.post(`/api/sports/requests/${requestId}/${action}`).set(as(who));

async function seedAccounts() {
  await seedDev(h.repos, h.services, () => NOW);
  // Start from no matches (or rides), so each test sees only its own.
  await h.ownerPool.query(
    `TRUNCATE content.notifications, content.dm_reads, content.dm_messages, content.dm_conversations, content.match_requests, content.matches,
              content.ride_chat_reads, content.ride_chat_messages, content.ride_requests, content.rides`,
  );
}

describe('Sports on Postgres', () => {
  it('the dev seed creates the four games, the request and the DM', async () => {
    await seedDev(h.repos, h.services, () => NOW);
    const matches = await list(DEV);
    expect(matches.map((m) => [m.sport, m.organizer.name, m.playersIn, m.playersTotal, m.status])).toEqual([
      ['Football', 'Meera', 7, 10, 'recruiting'],
      ['Badminton', 'Aarav', 3, 4, 'recruiting'],
      ['Cricket', 'Kabir', 5, 8, 'recruiting'],
      ['Table tennis', 'Ishaan', 2, 2, 'full'],
    ]);
    // Kabir also has Riya's seeded ride DM; this test is about the match one.
    const dm = ((await h.get('/api/messages').set(as(KABIR))).body as Array<{ subject: { kind: string }; other: object }>).find(
      (c) => c.subject.kind === 'match',
    );
    expect(conversation.parse(dm)).toMatchObject({
      role: 'organizer',
      other: { name: 'Riya' },
      subject: { kind: 'match', sport: 'Cricket', request: { status: 'requested' } },
      lastMessage: { text: 'Can I join? I bowl medium pace.', mine: false },
      unread: 1,
    });
    expect((dm as { other: object }).other).not.toHaveProperty('enrollment');
  });

  it('serves the join flow end to end', async () => {
    await seedAccounts();
    const m = await create(KABIR, { playersTotal: 3, playersAlreadyIn: 1 });
    const { conversationId, requestId } = await join(RIYA, KABIR, m.id);
    expect((await h.post(`/api/sports/matches/${m.id}/requests`).set(as(RIYA))).body.conversationId).toBe(conversationId);
    expect((await list(RIYA)).find((x) => x.id === m.id)).toMatchObject({ myRequest: 'requested', conversationId });

    expect((await decide(AARAV, requestId, 'accept')).status).toBe(404);
    expect((await decide(KABIR, requestId, 'decline')).status).toBe(204);
    expect((await h.post(`/api/sports/matches/${m.id}/requests`).set(as(RIYA))).status).toBe(200); // ask again
    expect((await decide(RIYA, requestId, 'withdraw')).status).toBe(204);
    expect((await decide(RIYA, requestId, 'withdraw')).status).toBe(409);
    expect((await h.post(`/api/sports/matches/${m.id}/requests`).set(as(RIYA))).status).toBe(200);
    expect((await decide(KABIR, requestId, 'accept')).status).toBe(204);

    const after = (await list(DEV)).find((x) => x.id === m.id);
    expect(after).toMatchObject({ playersIn: 2, status: 'recruiting' });
    const mine = (await h.get('/api/sports/mine').set(as(RIYA))).body as Match[];
    expect(mine.map((x) => [x.id, x.myRequest])).toEqual([[m.id, 'accepted']]);

    // Last spot: full, sorts last, and "I'm in" is refused while "Message organizer" still works.
    const { requestId: last } = await join(MEERA, KABIR, m.id);
    expect((await decide(KABIR, last, 'accept')).status).toBe(204);
    const other = await create(AARAV);
    expect((await list(DEV)).map((x) => [x.id, x.status])).toEqual([
      [other.id, 'recruiting'],
      [m.id, 'full'],
    ]);
    const refused = await h.post(`/api/sports/matches/${m.id}/requests`).set(as(DEV));
    expect(refused.status).toBe(409);
    expect((await h.post(`/api/sports/matches/${m.id}/conversation`).set(as(DEV))).status).toBe(200);
  });

  it('two concurrent accepts for the last spot fill it once (row lock)', async () => {
    await seedAccounts();
    const m = await create(KABIR, { playersTotal: 3, playersAlreadyIn: 2 });
    const a = await join(RIYA, KABIR, m.id);
    const b = await join(MEERA, KABIR, m.id);
    const c = await join(AARAV, KABIR, m.id);
    const results = await Promise.all([a, b, c].map((r) => decide(KABIR, r.requestId, 'accept')));
    expect(results.map((r) => r.status).sort()).toEqual([204, 409, 409]);
    expect((await list(DEV)).find((x) => x.id === m.id)).toMatchObject({ playersIn: 3, status: 'full' });
    const { rows } = await h.ownerPool.query(
      `SELECT count(*)::int AS n FROM content.match_requests WHERE match_id = $1 AND status = 'accepted'`,
      [m.id],
    );
    expect(rows[0].n).toBe(1);
  });

  it('content rows carry author ids only, and every one maps to an author link', async () => {
    await seedAccounts();
    const m = await create(KABIR);
    const { conversationId, requestId } = await join(RIYA, KABIR, m.id);
    await h.post(`/api/messages/${conversationId}/messages`).set(as(RIYA)).send({ text: 'Hi' }).expect(201);
    await h.get(`/api/messages/${conversationId}/messages`).set(as(KABIR)).expect(200);
    expect((await decide(KABIR, requestId, 'accept')).status).toBe(204);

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

    expect(await q('SELECT organizer_author_id FROM content.matches')).toEqual([{ organizer_author_id: kabir.author_id }]);
    expect(await q('SELECT player_author_id, status FROM content.match_requests')).toEqual([
      { player_author_id: riya.author_id, status: 'accepted' },
    ]);
    expect(await q('SELECT subject_kind, listing_id, match_id, starter_author_id, owner_author_id FROM content.dm_conversations')).toEqual([
      { subject_kind: 'match', listing_id: null, match_id: m.id, starter_author_id: riya.author_id, owner_author_id: kabir.author_id },
    ]);

    const dump = await h.ownerPool.query(
      `SELECT row_to_json(x)::text AS j FROM content.matches x
       UNION ALL SELECT row_to_json(r)::text FROM content.match_requests r
       UNION ALL SELECT row_to_json(c)::text FROM content.dm_conversations c
       UNION ALL SELECT row_to_json(m)::text FROM content.dm_messages m
       UNION ALL SELECT row_to_json(d)::text FROM content.dm_reads d`,
    );
    const all = dump.rows.map((r) => r.j as string).join('\n');
    expect(all).not.toContain(kabir.account_id);
    expect(all).not.toContain(riya.account_id);
    expect(all).not.toMatch(/[A-Z]\d{2}[A-Z]{3,5}\d{4}/);
  });

  it('one match DM per (match, player), even under parallel "I\'m in"', async () => {
    await seedAccounts();
    const m = await create(KABIR);
    const results = await Promise.all([1, 2, 3].map(() => h.post(`/api/sports/matches/${m.id}/requests`).set(as(RIYA))));
    expect(new Set(results.map((r) => r.body.conversationId as string)).size).toBe(1);
    const { rows } = await h.ownerPool.query('SELECT count(*)::int AS n FROM content.match_requests');
    expect(rows[0].n).toBe(1);
  });
});
