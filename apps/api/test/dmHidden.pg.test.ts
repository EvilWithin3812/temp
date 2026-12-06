import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDevAccounts } from '../src/db/devSeed';
import { createHarness, PUBLIC_ORIGIN, type Harness } from './harness';

/** Delete a chat for me on Postgres (decision 44): the list query and the hidden marks. */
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
const AARAV = 'E22CSEU0451';
const as = (enrollment: string) => ({ 'X-Dev-User': enrollment, Origin: PUBLIC_ORIGIN });
const listIds = async (who: string) =>
  ((await request(h.app).get('/api/messages').set(as(who)).expect(200)).body as Array<{ id: string }>).map((c) => c.id);

describe('hidden chats on Postgres', () => {
  it('hide, come back on the other side writing, hide again, undo', async () => {
    const listing = await request(h.app)
      .post('/api/market/listings')
      .set(as(AARAV))
      .send({ title: 'Lamp', pricePaise: 35000, category: 'Electronics', condition: 'Good', photoLabels: ['Lamp'] })
      .expect(201);
    const cid = (await request(h.app).post(`/api/market/listings/${listing.body.id}/conversation`).set(as(KABIR)).expect(200)).body
      .conversationId as string;
    await request(h.app).post(`/api/messages/${cid}/messages`).set(as(KABIR)).send({ text: 'Hi' }).expect(201);

    await request(h.app).delete(`/api/messages/${cid}`).set(as(AARAV)).expect(204);
    expect(await listIds(AARAV)).toEqual([]);
    expect(await listIds(KABIR)).toEqual([cid]);

    h.clock.advance(60_000);
    await request(h.app).post(`/api/messages/${cid}/messages`).set(as(KABIR)).send({ text: 'Hello?' }).expect(201);
    expect(await listIds(AARAV)).toEqual([cid]);

    h.clock.advance(60_000);
    await request(h.app).delete(`/api/messages/${cid}`).set(as(AARAV)).expect(204); // again: moves hidden_at
    expect(await listIds(AARAV)).toEqual([]);
    await request(h.app).post(`/api/messages/${cid}/restore`).set(as(AARAV)).expect(204);
    expect(await listIds(AARAV)).toEqual([cid]);
  });

  it('the database orders a delete and a message, whatever each server clock says', async () => {
    const listing = await request(h.app)
      .post('/api/market/listings')
      .set(as(AARAV))
      .send({ title: 'Lamp', pricePaise: 35000, category: 'Electronics', condition: 'Good', photoLabels: ['Lamp'] })
      .expect(201);
    const cid = (await request(h.app).post(`/api/market/listings/${listing.body.id}/conversation`).set(as(KABIR)).expect(200)).body
      .conversationId as string;

    // A message from a server whose clock runs 1 minute fast, then a delete from one on time:
    // the message came first, so the chat stays deleted.
    h.clock.advance(60_000);
    await request(h.app).post(`/api/messages/${cid}/messages`).set(as(KABIR)).send({ text: 'Hi' }).expect(201);
    h.clock.advance(-60_000);
    await request(h.app).delete(`/api/messages/${cid}`).set(as(AARAV)).expect(204);
    expect(await listIds(AARAV)).toEqual([]);

    // A delete from a fast server, then a reply from one on time: the reply came after, so the chat comes back.
    h.clock.advance(5 * 60_000);
    await request(h.app).delete(`/api/messages/${cid}`).set(as(AARAV)).expect(204);
    h.clock.advance(-60_000);
    await request(h.app).post(`/api/messages/${cid}/messages`).set(as(KABIR)).send({ text: 'Still there?' }).expect(201);
    expect(await listIds(AARAV)).toEqual([cid]);
  });
});
