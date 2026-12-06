import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  adminActivity,
  adminOverview,
  adminPeople,
  adminSystem,
  ADMIN_RANGES,
  STAT_METRICS,
  type AdminActivity,
} from '@circle/shared';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../../log';
import { AARAV, createHarness, KABIR, listingInput, MEERA, RIYA, type Harness } from '../../testing/harness';
import { requireAdmin } from './routes';
import { healthStatus } from './service';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MODULES = path.resolve(HERE, '..');

describe('admin access', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness({ admins: [KABIR] });
  });

  it('answers non-admins, signed out and unknown test accounts exactly like an unknown address', async () => {
    const unknown = await request(h.app).get('/api/no-such-thing');
    expect(unknown.status).toBe(404);
    for (const path of ['/api/admin/overview', '/api/admin/people', '/api/admin/activity?range=today', '/api/admin/system', '/api/admin/nope']) {
      for (const as of [undefined, AARAV, 'E99XXXU9999']) {
        const res = await h.get(path, as);
        expect({ path, as, status: res.status, body: res.body }).toEqual({ path, as, status: unknown.status, body: unknown.body });
      }
    }
    // Even a bad query: non-admins never reach validation.
    expect((await h.get('/api/admin/overview?range=forever', AARAV)).body).toEqual(unknown.body);
  });

  it('lets an admin in and records one visit per sitting (not one per API call)', async () => {
    expect((await h.get('/api/admin/overview', KABIR)).status).toBe(200);
    expect((await h.get('/api/admin/system', KABIR)).status).toBe(200);
    const kabir = h.seeded.find((r) => r.enrollment === KABIR)!;
    const visits = await h.repos.admin.recentVisits(10);
    expect(visits).toEqual([{ accountId: kabir.accountId, at: expect.any(Date) }]);
    h.clock.advance(11 * 60 * 1000);
    await h.get('/api/admin/system', KABIR);
    expect(await h.repos.admin.recentVisits(10)).toHaveLength(2);
    // Non-admins leave no visit.
    await h.get('/api/admin/system', AARAV);
    expect(await h.repos.admin.recentVisits(10)).toHaveLength(2);
  });

  it('logs an admin visit without the enrollment number (half of the sign-in email)', async () => {
    const lines: string[] = [];
    const log = createLogger('info', { write: (l: string) => void lines.push(l) });
    const viewer = { accountId: 'a1', enrollment: KABIR } as never;
    const mw = requireAdmin({ auth: { resolveViewer: async () => viewer }, adminIds: new Set(['a1']), admin: { recordVisit: async () => {} }, log });
    let passed = false;
    await mw({ headers: {}, cookies: {}, get: () => undefined, header: () => undefined } as never, {} as never, () => void (passed = true));
    expect(passed).toBe(true);
    expect(lines.join('')).toContain('admin.view');
    expect(lines.join('')).not.toContain(KABIR);
  });

  it('validates the range for admins', async () => {
    const res = await h.get('/api/admin/overview?range=forever', KABIR);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid');
  });
});

describe('admin endpoints', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness({ admins: [KABIR] });
    // Some activity: posts, a reply, a listing, people opening sections.
    await h.post('/api/feed/posts', AARAV, { flair: 'question', text: 'Library open?', anonymous: true });
    const p = await h.post('/api/feed/posts', MEERA, { flair: 'event', text: 'Fest', anonymous: false });
    await h.post(`/api/feed/posts/${p.body.id}/replies`, RIYA, { text: 'Yes', anonymous: true, replyToId: null });
    await h.post('/api/market/listings', AARAV, listingInput());
    await h.get('/api/rides', RIYA);
    await h.get('/api/rides', AARAV);
    await h.get('/api/market/listings', RIYA);
  });

  it('every endpoint, every range, parses with the shared schemas', async () => {
    for (const range of ADMIN_RANGES) {
      const overview = await h.get(`/api/admin/overview?range=${range}`, KABIR);
      expect(overview.status).toBe(200);
      adminOverview.parse(overview.body);
      const activity = await h.get(`/api/admin/activity?range=${range}`, KABIR);
      expect(activity.status).toBe(200);
      adminActivity.parse(activity.body);
    }
    adminPeople.parse((await h.get('/api/admin/people', KABIR)).body);
    adminSystem.parse((await h.get('/api/admin/system', KABIR)).body);
  });

  it('overview: accounts, sign-ups, active users, posts, IST series; AWS numbers null locally', async () => {
    const o = adminOverview.parse((await h.get('/api/admin/overview?range=today', KABIR)).body);
    expect(o).toMatchObject({
      accounts: { value: 6, previous: 0 },
      newAccounts: { value: 6, previous: 0 },
      // Everyone who made a signed-in request today, the admin included.
      activeUsers: { value: 4, previous: 0 },
      posts: { value: 2, previous: 0 },
      errors24h: null,
      mediaBytes: null,
      costUsd: null,
      costForecastUsd: null,
      databaseLimitBytes: 500 * 1024 * 1024,
    });
    expect(o.series.at(-1)!.at).toMatch(/T\d\d:00:00\+05:30$/);
    expect(o.series.reduce((sum, p) => sum + p.signups, 0)).toBe(6);
    const all = adminOverview.parse((await h.get('/api/admin/overview?range=all', KABIR)).body);
    expect(all.accounts.previous).toBeNull();
  });

  it('activity: registry totals (no usage), flairs, heat, ranked features, a series per metric', async () => {
    const a = adminActivity.parse((await h.get('/api/admin/activity?range=7d', KABIR)).body) as AdminActivity;
    const nonUsage = Object.entries(STAT_METRICS).filter(([, d]) => d.section !== 'usage').map(([m]) => m);
    expect(a.totals.map((t) => t.metric)).toEqual(nonUsage);
    const total = (m: string) => a.totals.find((t) => t.metric === m)!;
    expect(total('post.created')).toMatchObject({ value: 2, previous: 0, label: 'Posts', section: 'feed' });
    expect(total('reply.created').value).toBe(1);
    expect(total('listing.created').value).toBe(1);
    expect(a.flairs).toEqual([
      { flair: 'event', n: 1 },
      { flair: 'question', n: 1 },
    ]);
    // Heat: posts, reply, listing (not sign-ups, not opens) = 4, all in one IST hour.
    expect(a.heat.flat().reduce((x, y) => x + y, 0)).toBe(4);
    expect(a.features[0]).toEqual({ metric: 'open.rides', label: 'Rides', n: 2 });
    expect(a.features.map((f) => f.metric).sort()).toEqual(['open.dms', 'open.feed', 'open.lost', 'open.rides', 'open.sell', 'open.sports']);
    expect(Object.keys(a.series).sort()).toEqual(Object.keys(STAT_METRICS).sort());
    expect(a.series['post.created']).toHaveLength(7);
  });

  it('people: counts by kind, course and batch, the list with dates only, filters and paging', async () => {
    const p = adminPeople.parse((await h.get('/api/admin/people', KABIR)).body);
    expect(p.counts.total).toBe(6);
    expect(p.counts.byKind).toEqual([
      { kind: 'student', n: 6 },
      { kind: 'staff', n: 0 },
    ]);
    // Most first, then by name.
    expect(p.counts.byCourse).toEqual([
      { course: 'B.Tech CSE', n: 2 },
      { course: 'BBA (Hons)', n: 2 },
      { course: 'Other', n: 2 },
    ]);
    expect(p.counts.byBatch.map((b) => b.batch)).toEqual([2025, 2024, 2023, 2022, 2021]);
    expect(p.matching).toBe(6);
    expect(p.nextCursor).toBeNull();
    const kabir = p.users.find((u) => u.enrollment === KABIR)!;
    expect(kabir).toEqual({
      name: 'Kabir Malhotra',
      enrollment: KABIR,
      kind: 'student',
      course: 'BBA (Hons)',
      year: 4,
      status: 'active',
      joinedOn: '2026-11-01',
      lastSeenOn: '2026-11-01',
    });
    const bba = adminPeople.parse((await h.get('/api/admin/people?course=BBA%20(Hons)&batch=2023', KABIR)).body);
    expect(bba.users.map((u) => u.enrollment)).toEqual([KABIR]);
    expect(bba.matching).toBe(1);
    expect(adminPeople.parse((await h.get('/api/admin/people?q=meera', KABIR)).body).matching).toBe(1);
    expect(adminPeople.parse((await h.get('/api/admin/people?kind=staff', KABIR)).body).users).toEqual([]);
    expect((await h.get('/api/admin/people?cursor=nope', KABIR)).status).toBe(400);
  });

  it('system: database, budget, alerts and the admin visits by first name', async () => {
    const s = adminSystem.parse((await h.get('/api/admin/system', KABIR)).body);
    expect(s).toMatchObject({
      health: { status: 'normal', errors24h: null, coldStarts24h: null },
      traffic: { requests24h: null },
      media: { bytes: null, files: null },
      cost: { monthUsd: null, forecastUsd: null, budgetUsd: 6 },
      alerts: [],
      visits: [{ name: 'Kabir', at: expect.any(String) }],
    });
  });

  it('privacy: no response carries an account id or an author id', async () => {
    const bodies = [
      ...(await Promise.all(ADMIN_RANGES.map((r) => h.get(`/api/admin/overview?range=${r}`, KABIR)))),
      ...(await Promise.all(ADMIN_RANGES.map((r) => h.get(`/api/admin/activity?range=${r}`, KABIR)))),
      await h.get('/api/admin/people', KABIR),
      await h.get('/api/admin/system', KABIR),
    ].map((r) => r.text);
    for (const id of [...h.accountIds, ...h.authorIds]) for (const body of bodies) expect(body).not.toContain(id);
  });

  it('privacy: activity is never split by kind, course, year or batch', async () => {
    const a = (await h.get('/api/admin/activity?range=all', KABIR)).body as AdminActivity;
    const keys = new Set<string>();
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') {
        for (const [k, x] of Object.entries(v)) {
          keys.add(k);
          walk(x);
        }
      }
    };
    walk({ ...a, series: Object.values(a.series) });
    for (const k of ['kind', 'course', 'year', 'batch', 'enrollment', 'name']) expect(keys).not.toContain(k);
  });
});

describe('admin and stats privacy (source)', () => {
  /** Every non-test source file of the admin and stats modules, and the people figures they read. */
  const files = [
    ...['admin', 'stats'].flatMap((m) =>
      readdirSync(path.join(MODULES, m))
        .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
        .map((f) => path.join(MODULES, m, f)),
    ),
    ...['peopleRepository.ts', 'pgPeopleRepository.ts', 'peopleReport.ts'].map((f) => path.join(MODULES, 'accounts', f)),
  ];

  it('never mentions author links or author ids', () => {
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const code = readFileSync(f, 'utf8');
      expect({ file: path.basename(f), hits: code.match(/author_links|author_?id/gi) ?? [] }).toEqual({ file: path.basename(f), hits: [] });
    }
  });

  it('the counters table has no person columns (only metric, hour, flair, n)', () => {
    const sql = readFileSync(path.resolve(HERE, '../../../migrations/015_stats.sql'), 'utf8');
    const table = sql.slice(sql.indexOf('CREATE TABLE stats.counts'), sql.indexOf(');', sql.indexOf('CREATE TABLE stats.counts')));
    const columns = [...table.matchAll(/^\s+([a-z_]+)\s+(?:text|timestamptz|bigint)/gm)].map((m) => m[1]);
    expect(columns).toEqual(['metric', 'hour', 'flair', 'n']);
  });
});

describe('admin health status', () => {
  it('is down only when the database does not answer; many errors is "errors", not "down"', () => {
    expect(healthStatus(false, 0)).toBe('down');
    expect(healthStatus(true, 50)).toBe('errors');
    expect(healthStatus(true, 0)).toBe('normal');
    expect(healthStatus(true, null)).toBe('normal');
  });
});
