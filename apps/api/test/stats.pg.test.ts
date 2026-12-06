import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { adminActivity, adminOverview, adminPeople, adminSystem, ADMIN_RANGES } from '@circle/shared';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { seedDevAccounts } from '../src/db/devSeed';
import type { AccountRef } from '../src/modules/accounts';
import { testEnv } from './env';
import { createHarness, NOW, PUBLIC_ORIGIN, STUDENT, type Harness } from './harness';

/**
 * The admin page on Postgres (decision 29): migration 015 (tables, grants, backfill), live
 * counting, active-day marks and the admin API with its 404 parity.
 */
let h: Harness;
beforeAll(async () => {
  h = await createHarness({ authMode: 'dev' });
});
beforeEach(() => h.reset());
afterAll(() => h.close());

const MIGRATION = readFileSync(fileURLToPath(new URL('../migrations/015_stats.sql', import.meta.url)), 'utf8');
/** The migration's backfill statement, run again on purpose. */
const BACKFILL = MIGRATION.slice(MIGRATION.indexOf('INSERT INTO stats.counts'));

async function asRole(url: string, sql: string, values: unknown[] = []) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await client.query(sql, values);
  } finally {
    await client.end();
  }
}

type CountRow = { metric: string; hour: string; flair: string; n: number };
async function countRows(): Promise<CountRow[]> {
  const { rows } = await h.ownerPool.query<{ metric: string; hour: Date; flair: string; n: string }>(
    'SELECT metric, hour, flair, n FROM stats.counts ORDER BY metric, hour, flair',
  );
  return rows.map((r) => ({ metric: r.metric, hour: r.hour.toISOString(), flair: r.flair, n: Number(r.n) }));
}
const total = (rows: CountRow[], metric: string) => rows.filter((r) => r.metric === metric).reduce((s, r) => s + r.n, 0);

const KABIR = 'E23BBAU0107';
const AARAV = 'E22CSEU0451';
const MEERA = 'E21ECEU0213';
const RIYA = 'E24BBAU0332';

describe('migration 015: tables and grants', () => {
  it('both app roles can count and read stats.counts, but never delete', async () => {
    for (const url of [testEnv.contentDatabaseUrl, testEnv.identityDatabaseUrl]) {
      await asRole(
        url,
        `INSERT INTO stats.counts (metric, hour, flair, n) VALUES ('dm.message', '2026-11-15T09:30:00Z', '', 1)
         ON CONFLICT (metric, hour, flair) DO UPDATE SET n = stats.counts.n + EXCLUDED.n`,
      );
      expect((await asRole(url, 'SELECT n FROM stats.counts')).rows[0].n).toBeDefined();
      await expect(asRole(url, 'DELETE FROM stats.counts')).rejects.toMatchObject({ code: '42501' });
    }
    expect(await countRows()).toEqual([{ metric: 'dm.message', hour: '2026-11-15T09:30:00.000Z', flair: '', n: 2 }]);
  });

  it('keeps hours on IST hour starts (:30 UTC) and n positive', async () => {
    await expect(h.ownerPool.query(`INSERT INTO stats.counts VALUES ('dm.message', '2026-11-15T09:00:00Z', '', 1)`)).rejects.toMatchObject({
      code: '23514',
    });
    await expect(h.ownerPool.query(`INSERT INTO stats.counts VALUES ('dm.message', '2026-11-15T09:30:00Z', '', 0)`)).rejects.toMatchObject({
      code: '23514',
    });
  });

  it('active days and admin visits are identity-only', async () => {
    for (const table of ['identity.account_days', 'identity.admin_visits']) {
      await expect(asRole(testEnv.contentDatabaseUrl, `SELECT * FROM ${table}`)).rejects.toMatchObject({ code: '42501' });
      await asRole(testEnv.identityDatabaseUrl, `SELECT * FROM ${table}`);
      await expect(asRole(testEnv.identityDatabaseUrl, `DELETE FROM ${table}`)).rejects.toMatchObject({ code: '42501' });
    }
  });
});

describe('counting and the backfill', () => {
  it('counts live on Postgres, and the backfill rebuilds the same hourly counts from the rows', async () => {
    const refs = await seedDevAccounts(h.accounts);
    const who = (e: string) => refs.find((r) => r.enrollment === e)! as AccountRef;
    const [kabir, aarav, meera, riya] = [KABIR, AARAV, MEERA, RIYA].map(who) as [AccountRef, AccountRef, AccountRef, AccountRef];
    // An account that never confirmed: not a sign-up.
    await h.signIn(STUDENT);

    const s = h.services;
    const p1 = await s.feed.create(kabir, { flair: 'question', text: 'Poll', anonymous: true, pollOptions: ['A', 'B'] });
    h.clock.advance(60 * 60 * 1000); // the next hour
    const p2 = await s.feed.create(aarav, { flair: 'event', text: 'Fest', anonymous: false });
    await s.feed.setUpvote(aarav, p1.id, true);
    await s.feed.setUpvote(meera, p1.id, true);
    await s.feed.setUpvote(meera, p2.id, true);
    await s.feed.setSaved(meera, p1.id, true);
    await s.feed.vote(aarav, p1.id, p1.poll!.options[0]!.id);
    const r1 = await s.threads.create(aarav, p1.id, { text: 'Reply', anonymous: true, replyToId: null });
    await s.threads.setUpvote(kabir, p1.id, r1.id, true);

    const ride = await s.rides.create(kabir, { direction: 'leaving', destination: 'Airport', departAt: new Date(NOW.getTime() + 864e5).toISOString(), seatsTotal: 2 });
    const { conversationId: rideDm } = await s.rides.requestSeat(riya, ride.id);
    const rideRequest = (await s.chat.get(kabir, rideDm)).subject;
    if (rideRequest.kind !== 'ride' || !rideRequest.request) throw new Error('no request');
    await s.rides.decide(kabir, rideRequest.request.id, 'accept');

    const listing = await s.market.create(aarav, { title: 'Lamp', pricePaise: 100, category: 'Hostel', condition: 'Good', photoLabels: [] });
    const { conversationId: listingDm } = await s.market.openConversation(kabir, listing.id);
    await s.chat.send(kabir, listingDm, 'Hi');
    await s.chat.send(aarav, listingDm, 'Hello');
    await s.market.markSold(aarav, listing.id);

    const match = await s.sports.create(kabir, { sport: 'Badminton', startsAt: new Date(NOW.getTime() + 864e5).toISOString(), playersTotal: 4, playersAlreadyIn: 1 });
    const { conversationId: matchDm } = await s.sports.requestToJoin(meera, match.id);
    const matchRequest = (await s.chat.get(kabir, matchDm)).subject;
    if (matchRequest.kind !== 'match' || !matchRequest.request) throw new Error('no request');
    await s.sports.decide(kabir, matchRequest.request.id, 'accept');

    const item = await s.lostFound.create(riya, { kind: 'lost', what: 'Bottle', where: 'Gym', when: NOW.toISOString(), anonymous: true });
    await s.lostFound.resolve(riya, item.id);

    // Photos and a video, attached the way the media module stores them (rows only; the files don't matter here).
    const p3 = await s.feed.create(meera, { flair: 'meme', text: 'Photos', anonymous: true });
    const p4 = await s.feed.create(riya, { flair: 'meme', text: 'Video', anonymous: true });
    const attach = async (postId: string, authorId: string, kind: 'photo' | 'video', position: number) => {
      const id = randomUUID();
      await h.ownerPool.query(
        `INSERT INTO content.media (id, author_id, purpose, status, bytes, width, height, created_at, ready_at, attached_at, kind, duration_sec)
         VALUES ($1, $2, 'post', 'attached', 100, 8, 6, $3, $3, $3, $4, $5)`,
        [id, authorId, h.clock.now(), kind, kind === 'video' ? 12 : null],
      );
      await h.ownerPool.query('INSERT INTO content.post_media (post_id, media_id, position) VALUES ($1, $2, $3)', [postId, id, position]);
    };
    await attach(p3.id, meera.authorId, 'photo', 0);
    await attach(p3.id, meera.authorId, 'photo', 1);
    await attach(p4.id, riya.authorId, 'video', 0);
    await attach(p4.id, riya.authorId, 'photo', 1); // the cover: not a photo posted

    const live = await countRows();
    expect(total(live, 'account.created')).toBe(6);
    expect(total(live, 'post.created')).toBe(4);
    expect(total(live, 'ride.full')).toBe(1);
    expect(live.filter((r) => r.metric === 'post.created').map((r) => r.flair).sort()).toEqual(['event', 'meme', 'question']);
    // Every count sits on an IST hour start.
    for (const r of live) expect(r.hour).toMatch(/:30:00\.000Z$/);

    await h.ownerPool.query('TRUNCATE stats.counts');
    await h.ownerPool.query(BACKFILL);
    const backfilled = await countRows();

    // Content rows carry the app clock, so every backfilled (metric, hour, flair) matches what was counted live.
    const notBackfilled = new Set(['account.created', 'ride.full', 'share.opened', 'media.photo', 'media.video']);
    const comparable = (rows: CountRow[]) => rows.filter((r) => !notBackfilled.has(r.metric) && !r.metric.startsWith('open.'));
    expect(comparable(backfilled)).toEqual(comparable(live));
    // Accounts use the database clock (first sign-in); only confirmed ones count.
    expect(total(backfilled, 'account.created')).toBe(6);
    expect(total(backfilled, 'media.photo')).toBe(2);
    expect(total(backfilled, 'media.video')).toBe(1);
    expect(total(backfilled, 'ride.full')).toBe(0);

    // Safe to run again: nothing doubles.
    await h.ownerPool.query(BACKFILL);
    expect(await countRows()).toEqual(backfilled);
  });
});

describe('active users on Postgres', () => {
  it('a signed-in request marks today (IST) once; signing in alone does not', async () => {
    const token = await h.signUpActive();
    const days = async () => (await h.ownerPool.query<{ day: string }>("SELECT to_char(day, 'YYYY-MM-DD') AS day FROM identity.account_days")).rows;
    expect(await days()).toEqual([]);
    await h.get('/api/feed/posts', token).expect(200);
    await h.get('/api/rides', token).expect(200);
    expect(await days()).toEqual([{ day: '2026-11-15' }]);
    // Another server (no in-memory mark yet) writing the same day: ON CONFLICT, still one row.
    const accountId = (await h.ownerPool.query<{ id: string }>('SELECT id FROM identity.accounts')).rows[0]!.id;
    await h.repos.accounts.markSeen(accountId, '2026-11-15');
    expect(await days()).toHaveLength(1);
  });
});

describe('admin API on Postgres', () => {
  async function adminApp(adminIds: string[]) {
    return createApp({
      config: { ...h.config, ADMIN_ACCOUNT_IDS: adminIds },
      services: h.services,
      rateLimits: h.stores.rateLimits,
      log: h.log,
    });
  }

  it('non-admins and signed-out requests get exactly the unknown-address 404; admins get in, visit recorded and logged without who', async () => {
    const refs = await seedDevAccounts(h.accounts);
    const kabir = refs.find((r) => r.enrollment === KABIR)!;
    const app = await adminApp([kabir.accountId]);
    const unknown = await request(app).get('/api/nope');
    const nonAdminSession = await h.signUpActive();
    for (const path of ['/api/admin/overview', '/api/admin/people', '/api/admin/activity', '/api/admin/system']) {
      for (const res of [
        await request(app).get(path),
        await request(app).get(path).set('Cookie', `circle_session=${nonAdminSession}`),
        await request(app).get(path).set('X-Dev-User', AARAV),
      ]) {
        expect({ status: res.status, body: res.body, type: res.headers['content-type'] }).toEqual({
          status: unknown.status,
          body: unknown.body,
          type: unknown.headers['content-type'],
        });
      }
    }
    expect((await h.ownerPool.query('SELECT 1 FROM identity.admin_visits')).rowCount).toBe(0);
    h.logLines.length = 0;

    const as = (path: string) => request(app).get(path).set('X-Dev-User', KABIR).set('Origin', PUBLIC_ORIGIN);
    expect((await as('/api/admin/system')).status).toBe(200);
    const visits = await h.ownerPool.query<{ account_id: string }>('SELECT account_id FROM identity.admin_visits');
    expect(visits.rows).toEqual([{ account_id: kabir.accountId }]);
    // Logged, but never with the enrollment number (half of the sign-in email).
    expect(h.logLines.some((l) => (JSON.parse(l) as { msg: string }).msg === 'admin.view')).toBe(true);
    expect(h.logLines.join('')).not.toContain(KABIR);
  });

  it('every endpoint answers in the shared shapes, from Postgres', async () => {
    const refs = await seedDevAccounts(h.accounts);
    const kabir = refs.find((r) => r.enrollment === KABIR)!;
    await h.services.feed.create(kabir, { flair: 'question', text: 'Q', anonymous: true });
    const app = await adminApp([kabir.accountId]);
    const as = (path: string) => request(app).get(path).set('X-Dev-User', KABIR);
    for (const range of ADMIN_RANGES) {
      const o = adminOverview.parse((await as(`/api/admin/overview?range=${range}`).expect(200)).body);
      expect(o.accounts.value).toBe(6);
      expect(o.databaseBytes).toBeGreaterThan(0);
      const a = adminActivity.parse((await as(`/api/admin/activity?range=${range}`).expect(200)).body);
      expect(a.totals.find((t) => t.metric === 'post.created')!.value).toBe(1);
      expect(a.flairs).toEqual([{ flair: 'question', n: 1 }]);
    }
    const people = adminPeople.parse((await as('/api/admin/people?course=BBA%20(Hons)').expect(200)).body);
    expect(people.users.map((u) => u.enrollment).sort()).toEqual([KABIR, RIYA].sort());
    expect(people.users.find((u) => u.enrollment === KABIR)!.lastSeenOn).toBe('2026-11-15');
    for (const u of people.users) expect(u.joinedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const page = adminPeople.parse((await as('/api/admin/people?q=%25').expect(200)).body);
    expect(page.matching).toBe(0); // a literal "%" matches no name
    const system = adminSystem.parse((await as('/api/admin/system').expect(200)).body);
    expect(system.health.status).toBe('normal');
    expect(system.database.bytes).toBeGreaterThan(0);
    expect(system.visits).toEqual([{ name: 'Kabir', at: expect.any(String) }]);
  });
});
