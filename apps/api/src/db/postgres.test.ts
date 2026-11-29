import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { createPgRepositories, createServices } from '../container';
import { seedDev } from './devSeed';
import { runMigrations } from './migrations';
import request from 'supertest';

/**
 * Runs only with TEST_DATABASE_URL set (e.g. postgres://postgres:…@localhost:5432/circle_test).
 * Uses a throwaway schema, so it never touches existing tables.
 */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('Postgres repositories', () => {
  const schema = `test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  let pool: pg.Pool;

  beforeAll(async () => {
    const admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await admin.end();
    pool = new pg.Pool({ connectionString: url, options: `-c search_path="${schema}"` });
    expect(await runMigrations(pool)).toEqual(['001_market_dm.sql', '002_sports.sql']);
    expect(await runMigrations(pool)).toEqual([]);
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
    await pool.end();
  });

  it('serves the Buy & Sell flow end to end', async () => {
    const repos = createPgRepositories(pool);
    const services = createServices(repos, () => new Date());
    await seedDev(repos, services);
    expect(await seedDev(repos, services)).toMatchObject({ listings: 0, matches: 0 });

    const app = createApp({ services, authMode: 'dev' });
    const listings = await request(app).get('/api/market/listings').set('X-Dev-User', 'E23BBAU0107');
    expect(listings.status).toBe(200);
    const keyboard = (listings.body as Array<{ id: string; seller: string }>).find((l) => l.seller === 'E22CSEU0451');
    if (!keyboard) throw new Error('seeded listing missing');

    const open = await request(app).post(`/api/market/listings/${keyboard.id}/conversation`).set('X-Dev-User', 'E23BBAU0107');
    const again = await request(app).post(`/api/market/listings/${keyboard.id}/conversation`).set('X-Dev-User', 'E23BBAU0107');
    expect(again.body.conversationId).toBe(open.body.conversationId);
    const cid = open.body.conversationId as string;

    await request(app).post(`/api/messages/${cid}/messages`).set('X-Dev-User', 'E23BBAU0107').send({ text: 'Hi' });
    const inbox = await request(app).get('/api/messages').set('X-Dev-User', 'E22CSEU0451');
    expect(inbox.body[0]).toMatchObject({ id: cid, unread: 1, role: 'seller', lastMessage: { text: 'Hi', mine: false } });

    const msgs = await request(app).get(`/api/messages/${cid}/messages`).set('X-Dev-User', 'E22CSEU0451');
    expect(msgs.body).toHaveLength(1);
    const after = await request(app).get(`/api/messages/${cid}`).set('X-Dev-User', 'E22CSEU0451');
    expect(after.body.unread).toBe(0);

    const sold = await request(app).post(`/api/market/listings/${keyboard.id}/sold`).set('X-Dev-User', 'E22CSEU0451');
    expect(sold.body.status).toBe('sold');
    const late = await request(app).post(`/api/market/listings/${keyboard.id}/conversation`).set('X-Dev-User', 'E21ECEU0213');
    expect(late.status).toBe(409);
  });

  it('serves the Sports flow end to end, and two concurrent accepts fill the last spot once', async () => {
    const repos = createPgRepositories(pool);
    const services = createServices(repos, () => new Date());
    await seedDev(repos, services);
    const app = createApp({ services, authMode: 'dev' });
    const as = (enrollment: string) => ({ 'X-Dev-User': enrollment });

    // Seeded: Riya asked to join Kabir's cricket game, with one message.
    const seeded = await request(app).get('/api/messages').set(as('E24BBAU0332'));
    const cricketDm = (seeded.body as Array<{ subject: { kind: string; sport?: string } }>).find(
      (c) => c.subject.kind === 'match' && c.subject.sport === 'Cricket',
    );
    expect(cricketDm).toMatchObject({ role: 'player', other: { name: 'Kabir' }, subject: { request: { status: 'requested' } } });
    expect(cricketDm).not.toHaveProperty('other.enrollment');
    const list = await request(app).get('/api/sports/matches').set(as('E21ECEU0213'));
    expect(list.body.at(-1)).toMatchObject({ sport: 'Table tennis', status: 'full' });

    const startsAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const created = await request(app)
      .post('/api/sports/matches')
      .set(as('E23BBAU0107'))
      .send({ sport: 'Squash', startsAt, playersTotal: 2, playersAlreadyIn: 1 });
    expect(created.status).toBe(201);
    const matchId = created.body.id as string;

    const requestIds: string[] = [];
    for (const player of ['E22CSEU0451', 'E21ECEU0213']) {
      const joined = await request(app).post(`/api/sports/matches/${matchId}/requests`).set(as(player));
      const again = await request(app).post(`/api/sports/matches/${matchId}/requests`).set(as(player));
      expect(again.body.conversationId).toBe(joined.body.conversationId);
      const c = await request(app).get(`/api/messages/${joined.body.conversationId}`).set(as('E23BBAU0107'));
      expect(c.body).toMatchObject({ role: 'organizer', subject: { kind: 'match', request: { status: 'requested' } } });
      requestIds.push(c.body.subject.request.id as string);
    }

    const results = await Promise.all(
      requestIds.map((id) => request(app).post(`/api/sports/requests/${id}/accept`).set(as('E23BBAU0107'))),
    );
    expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
    const mine = await request(app).get('/api/sports/mine').set(as('E23BBAU0107'));
    expect((mine.body as Array<{ id: string }>).find((m) => m.id === matchId)).toMatchObject({ status: 'full', playersIn: 2 });

    // Whoever was accepted can't withdraw (409); the other one still can (204).
    const first = await request(app).post(`/api/sports/requests/${requestIds[0]}/withdraw`).set(as('E22CSEU0451'));
    const second = await request(app).post(`/api/sports/requests/${requestIds[1]}/withdraw`).set(as('E21ECEU0213'));
    expect([first.status, second.status].sort()).toEqual([204, 409]);
  });
});
