import { conversation, lostItem, type LostItem } from '@circle/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDev } from '../src/db/devSeed';
import { createHarness, NOW, PUBLIC_ORIGIN, type Harness } from './harness';

/** Lost & Found end to end on Postgres (content through circle_content), photos included. */
let h: Harness;
beforeAll(async () => {
  h = await createHarness({ authMode: 'dev' });
});
beforeEach(() => h.reset());
afterAll(() => h.close());

const KABIR = 'E23BBAU0107';
const AARAV = 'E22CSEU0451';
const RIYA = 'E24BBAU0332';
const as = (enrollment: string) => ({ 'X-Dev-User': enrollment, Origin: PUBLIC_ORIGIN });

const EXIF_JPEG = Buffer.from([
  0xff, 0xd8,
  0xff, 0xe1, 0x00, 0x0f, ...Buffer.from('Exif\0\0GPS 28N', 'latin1'),
  0xff, 0xdb, 0x00, 0x04, 0x01, 0x02,
  0xff, 0xda, 0x00, 0x04, 0x01, 0x00, 0x12, 0x34,
  0xff, 0xd9,
]);

describe('Lost & Found on Postgres', () => {
  it('posts, stores a clean photo, opens an anonymous DM and resolves', async () => {
    await seedDev(h.repos, h.services, () => NOW);
    const created = await h
      .post('/api/lost/items')
      .set(as(KABIR))
      .send({ kind: 'found', what: 'Silver ring', where: 'Gym changing room', when: NOW.toISOString(), checkQuestion: 'What is engraved inside?', anonymous: true })
      .expect(201);
    const item = lostItem.parse(created.body);

    await request(h.app).put(`/api/lost/items/${item.id}/photo`).set(as(KABIR)).set('Content-Type', 'image/jpeg').send(EXIF_JPEG).expect(204);
    const photo = await h.get(`/api/lost/items/${item.id}/photo`).set(as(AARAV)).buffer(true).expect(200);
    expect((photo.body as Buffer).toString('latin1')).not.toContain('Exif');

    const list = (await h.get('/api/lost/items').set(as(AARAV))).body as LostItem[];
    expect(list.map((i) => i.what)).toContain('Silver ring');
    expect(list.find((i) => i.id === item.id)).toMatchObject({ hasPhoto: true, author: { kind: 'anonymous' } });
    expect(list).toHaveLength(5); // 4 seeded + this one

    const open = await h.post(`/api/lost/items/${item.id}/conversation`).set(as(AARAV)).send({ answer: 'A & K' }).expect(200);
    const cid = open.body.conversationId as string;
    const asReplier = conversation.parse((await h.get(`/api/messages/${cid}`).set(as(AARAV))).body);
    expect(asReplier).toMatchObject({ role: 'replier', other: { name: 'Anonymous', anonymous: true }, subject: { kind: 'lost', hasPhoto: true } });
    const msgs = await h.get(`/api/messages/${cid}/messages`).set(as(KABIR));
    expect(msgs.body).toEqual([expect.objectContaining({ text: 'Check answer: A & K' })]);

    await h.post(`/api/lost/items/${item.id}/resolve`).set(as(KABIR)).expect(200);
    await h.post(`/api/lost/items/${item.id}/conversation`).set(as(RIYA)).send({ answer: 'x' }).expect(409);
  });

  it('enforces one DM per (item, replier) and the subject check in the database', async () => {
    await seedDev(h.repos, h.services, () => NOW);
    const items = (await h.get('/api/lost/items').set(as(KABIR))).body as LostItem[];
    const bottle = items.find((i) => i.what === 'Blue steel water bottle');
    if (!bottle) throw new Error('seeded item missing');
    expect(bottle.author).toEqual({ kind: 'enrollment', enrollment: 'E23MECU0118' });
    const [a, b] = await Promise.all([
      h.post(`/api/lost/items/${bottle.id}/conversation`).set(as(KABIR)).send({}),
      h.post(`/api/lost/items/${bottle.id}/conversation`).set(as(KABIR)).send({}),
    ]);
    expect(a.body.conversationId).toBe(b.body.conversationId);
    await expect(
      h.ownerPool.query(`UPDATE content.dm_conversations SET listing_id = NULL, lost_item_id = NULL WHERE id = $1`, [a.body.conversationId]),
    ).rejects.toThrow(/dm_conversations_subject_check/);
  });
});
