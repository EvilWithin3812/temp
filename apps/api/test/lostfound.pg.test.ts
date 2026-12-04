import { conversation, lostItem, mediaReady, uploadTicket, type LostItem, type MediaPurpose, type MediaReady } from '@circle/shared';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDev, seedDevAccounts } from '../src/db/devSeed';
import { createPgLegacyLostPhotoSource, moveLegacyLostPhotos } from '../src/modules/lostfound';
import { gpsJpeg } from '../src/testing/jpeg';
import { createHarness, NOW, PUBLIC_ORIGIN, type Harness } from './harness';
import { namedAs } from '../src/testing/authors';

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
const count = async (table: string) =>
  Number((await h.ownerPool.query<{ n: string }>(`SELECT count(*) AS n FROM content.${table}`)).rows[0]!.n);
const itemInput = (extra: Record<string, unknown> = {}) => ({
  kind: 'found',
  what: 'Silver ring',
  where: 'Gym changing room',
  when: NOW.toISOString(),
  checkQuestion: 'What is engraved inside?',
  anonymous: true,
  ...extra,
});

async function uploadPhoto(who: string, purpose: MediaPurpose = 'lost'): Promise<MediaReady> {
  const jpeg = gpsJpeg();
  const t = await h
    .post('/api/media/uploads')
    .set(as(who))
    .send({ kind: 'photo', contentType: 'image/jpeg', bytes: jpeg.length, purpose })
    .expect(201);
  const ticket = uploadTicket.parse(t.body);
  await request(h.app).put(ticket.uploadUrl).set('Origin', PUBLIC_ORIGIN).set(ticket.headers).send(jpeg).expect(200);
  return mediaReady.parse((await h.post(`/api/media/${ticket.mediaId}/complete`).set(as(who)).expect(200)).body);
}

describe('Lost & Found on Postgres', () => {
  it('posts with a clean photo, opens an anonymous DM and resolves', async () => {
    await seedDev(h.repos, h.services, () => NOW);
    const photo = await uploadPhoto(KABIR);
    const created = await h.post('/api/lost/items').set(as(KABIR)).send(itemInput({ photoIds: [photo.mediaId] })).expect(201);
    const item = lostItem.parse(created.body);
    expect(item.photoUrls).toEqual([photo.url]);
    expect(readFileSync(path.join(h.mediaDir, `media/${photo.mediaId}.jpg`)).toString('latin1')).not.toMatch(/Exif|Kabir/);
    const links = await h.ownerPool.query('SELECT item_id, media_id, position FROM content.lost_photos');
    expect(links.rows).toEqual([{ item_id: item.id, media_id: photo.mediaId, position: 0 }]);

    const list = (await h.get('/api/lost/items').set(as(AARAV))).body as LostItem[];
    expect(list.find((i) => i.id === item.id)).toMatchObject({ photoUrls: [photo.url], author: { kind: 'anonymous' } });
    expect(list.filter((i) => i.id !== item.id).every((i) => i.photoUrls.length === 0)).toBe(true);
    expect(list).toHaveLength(5); // 4 seeded + this one

    const open = await h.post(`/api/lost/items/${item.id}/conversation`).set(as(AARAV)).send({ answer: 'A & K' }).expect(200);
    const cid = open.body.conversationId as string;
    const asReplier = conversation.parse((await h.get(`/api/messages/${cid}`).set(as(AARAV))).body);
    expect(asReplier).toMatchObject({
      role: 'replier',
      other: { name: 'Anonymous', anonymous: true },
      subject: { kind: 'lost', photoUrl: photo.url },
    });
    const msgs = await h.get(`/api/messages/${cid}/messages`).set(as(KABIR));
    expect(msgs.body).toEqual([expect.objectContaining({ text: 'Check answer: A & K' })]);

    await h.post(`/api/lost/items/${item.id}/resolve`).set(as(KABIR)).expect(200);
    await h.post(`/api/lost/items/${item.id}/conversation`).set(as(RIYA)).send({ answer: 'x' }).expect(409);
  });

  it('a photo that can’t be used is a 400 and rolls the item back (a retry makes no duplicate)', async () => {
    await seedDevAccounts(h.accounts);
    const theirs = await uploadPhoto(AARAV);
    const forListing = await uploadPhoto(KABIR, 'listing');
    const mine = await uploadPhoto(KABIR);
    for (const photoIds of [[theirs.mediaId], [forListing.mediaId]]) {
      await h.post('/api/lost/items').set(as(KABIR)).send(itemInput({ photoIds })).expect(400);
    }
    expect(await count('lost_items')).toBe(0);
    expect(await count('lost_photos')).toBe(0);

    await h.post('/api/lost/items').set(as(KABIR)).send(itemInput({ photoIds: [mine.mediaId] })).expect(201);
    const reused = await h.post('/api/lost/items').set(as(KABIR)).send(itemInput({ photoIds: [mine.mediaId] }));
    expect(reused.status).toBe(400);
    expect(reused.body.error.message).toBe('photoIds: this photo is already used');
    expect(await count('lost_items')).toBe(1);
    expect(await count('lost_photos')).toBe(1);
  });

  it('the old photo routes are gone', async () => {
    await seedDevAccounts(h.accounts);
    const item = (await h.post('/api/lost/items').set(as(KABIR)).send(itemInput()).expect(201)).body as LostItem;
    await request(h.app).put(`/api/lost/items/${item.id}/photo`).set(as(KABIR)).set('Content-Type', 'image/jpeg').send(gpsJpeg()).expect(404);
    await h.get(`/api/lost/items/${item.id}/photo`).set(as(AARAV)).expect(404);
  });

  it('lost:move-photos copies old bytea photos into media once, as circle_content', async () => {
    await seedDevAccounts(h.accounts);
    const item = (await h.post('/api/lost/items').set(as(KABIR)).send(itemInput()).expect(201)).body as LostItem;
    expect(item.photoUrls).toEqual([]);
    // An old photo, as the API stored it before migration 017 (seeded as the owner; the API no longer writes there).
    const uploadedAt = new Date(NOW.getTime() - 60_000);
    await h.ownerPool.query(
      `INSERT INTO content.lost_item_photos (item_id, content_type, bytes, uploaded_at) VALUES ($1, 'image/jpeg', $2, $3)`,
      [item.id, gpsJpeg(), uploadedAt],
    );

    const move = () => moveLegacyLostPhotos({ source: createPgLegacyLostPhotoSource(h.contentPool), media: h.services.media });
    expect(await move()).toEqual({ moved: 1, alreadyMoved: 0, failed: [] });
    const after = (await h.get(`/api/lost/items/${item.id}`).set(as(AARAV)).expect(200)).body as LostItem;
    expect(after.photoUrls).toEqual([expect.stringMatching(/^\/media\/[\w-]+\.jpg$/)]);
    const file = path.join(h.mediaDir, after.photoUrls[0]!.slice(1));
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file).toString('latin1')).not.toMatch(/Exif|Kabir/);
    const { rows } = await h.ownerPool.query('SELECT status, purpose, created_at FROM content.media');
    expect(rows).toEqual([{ status: 'attached', purpose: 'lost', created_at: uploadedAt }]);

    expect(await move()).toEqual({ moved: 0, alreadyMoved: 1, failed: [] });
    expect(await count('media')).toBe(1);
    expect(await count('lost_item_photos')).toBe(1); // never deleted here; a later migration drops the table
  });

  it('enforces one DM per (item, replier) and the subject check in the database', async () => {
    await seedDev(h.repos, h.services, () => NOW);
    const items = (await h.get('/api/lost/items').set(as(KABIR))).body as LostItem[];
    const bottle = items.find((i) => i.what === 'Blue steel water bottle');
    if (!bottle) throw new Error('seeded item missing');
    expect(bottle.author).toEqual(namedAs('E23MECU0118'));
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
