import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDevAccounts } from '../src/db/devSeed';
import { runChatCleanup } from '../src/jobs/chatCleanup';
import { createLogger } from '../src/log';
import { createHarness, NOW, PUBLIC_ORIGIN, type Harness } from './harness';

/** The chat clean-up on Postgres (decision 45): real queries, delete order and grants (circle_content). */
let h: Harness;
beforeAll(async () => {
  h = await createHarness({ authMode: 'dev' });
});
beforeEach(async () => {
  await h.reset();
  await seedDevAccounts(h.accounts);
});
afterAll(() => h.close());

const KABIR = 'E23BBAU0107';
const RIYA = 'E24BBAU0332';
const AARAV = 'E22CSEU0451';
const HOUR = 3_600_000;
const as = (who: string) => ({ 'X-Dev-User': who, Origin: PUBLIC_ORIGIN });
const count = async (table: string) => Number((await h.ownerPool.query(`SELECT count(*) FROM content.${table}`)).rows[0].count);

describe('chat clean-up on Postgres', () => {
  it('erases a departed ride’s DM, group chat and bell items, and a sold listing’s DM, keeping the rows', async () => {
    const ride = await request(h.app)
      .post('/api/rides')
      .set(as(KABIR))
      .send({ direction: 'leaving', destination: 'IGI Airport, T3', departAt: new Date(NOW.getTime() + 2 * HOUR).toISOString(), seatsTotal: 4 })
      .expect(201);
    const cid = (await request(h.app).post(`/api/rides/${ride.body.id}/requests`).set(as(RIYA)).expect(200)).body.conversationId as string;
    const requestId = (await request(h.app).get(`/api/messages/${cid}`).set(as(KABIR)).expect(200)).body.subject.request.id as string;
    await request(h.app).post(`/api/rides/requests/${requestId}/accept`).set(as(KABIR)).expect(204);
    await request(h.app).post(`/api/rides/${ride.body.id}/chat/messages`).set(as(RIYA)).send({ text: 'Gate 2?' }).expect(201);
    await request(h.app).delete(`/api/messages/${cid}`).set(as(RIYA)).expect(204); // a hidden mark too

    const listing = await request(h.app)
      .post('/api/market/listings')
      .set(as(AARAV))
      .send({ title: 'Lamp', pricePaise: 35000, category: 'Electronics', condition: 'Good', photoLabels: ['Lamp'] })
      .expect(201);
    const lcid = (await request(h.app).post(`/api/market/listings/${listing.body.id}/conversation`).set(as(KABIR)).expect(200)).body
      .conversationId as string;
    await request(h.app).post(`/api/messages/${lcid}/messages`).set(as(KABIR)).send({ text: 'Available?' }).expect(201);
    await request(h.app).post(`/api/market/listings/${listing.body.id}/sold`).set(as(AARAV)).expect(200);

    expect(await count('ride_chat_messages')).toBeGreaterThan(0);
    h.clock.advance(4 * 24 * HOUR);
    const result = await runChatCleanup({ ...h.services, log: createLogger('silent') }, h.clock.now());
    expect(result).toEqual({ dms: 2, rideChats: 1, gameChats: 0 });
    for (const table of ['dm_conversations', 'dm_messages', 'dm_reads', 'dm_hidden', 'ride_chat_messages', 'ride_chat_reads']) {
      expect(await count(table)).toBe(0);
    }
    expect(Number((await h.ownerPool.query('SELECT count(*) FROM content.notifications WHERE conversation_id IS NOT NULL OR ride_id IS NOT NULL')).rows[0].count)).toBe(0);
    expect(await count('rides')).toBe(1);
    expect(await count('listings')).toBe(1);
  });
});
