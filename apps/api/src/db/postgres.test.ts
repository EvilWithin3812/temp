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
    expect(await runMigrations(pool)).toEqual(['001_market_dm.sql']);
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
    expect((await seedDev(repos, services)).listings).toBe(0);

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
});
