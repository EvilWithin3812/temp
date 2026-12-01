import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { mediaReady, uploadTicket, type MediaPurpose, type MediaReady } from '@circle/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDevAccounts } from '../src/db/devSeed';
import { gpsJpeg } from '../src/testing/jpeg';
import { createHarness, PUBLIC_ORIGIN, type Harness } from './harness';

/** Photo uploads end to end on Postgres (circle_content) with files in a temp folder. */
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
const post = (p: string, who: string) => request(h.app).post(p).set(as(who));
const file = (key: string) => path.join(h.mediaDir, key);
const count = async (table: string) =>
  Number((await h.ownerPool.query<{ n: string }>(`SELECT count(*) AS n FROM content.${table}`)).rows[0]!.n);

async function uploadPhoto(who: string, purpose: MediaPurpose = 'post'): Promise<MediaReady> {
  const jpeg = gpsJpeg();
  const t = await post('/api/media/uploads', who)
    .send({ kind: 'photo', contentType: 'image/jpeg', bytes: jpeg.length, purpose })
    .expect(201);
  const ticket = uploadTicket.parse(t.body);
  await request(h.app).put(ticket.uploadUrl).set('Origin', PUBLIC_ORIGIN).set(ticket.headers).send(jpeg).expect(200);
  expect(existsSync(file(`uploads/${ticket.mediaId}.jpg`))).toBe(true);
  const done = await post(`/api/media/${ticket.mediaId}/complete`, who).expect(200);
  return mediaReady.parse(done.body);
}

const postInput = (extra: Record<string, unknown>) => ({ flair: 'meme', text: 'Look', anonymous: true, ...extra });
const listingInput = (extra: Record<string, unknown>) => ({
  title: 'Desk lamp',
  pricePaise: 50000,
  category: 'Hostel',
  condition: 'Good',
  photoLabels: [],
  ...extra,
});

describe('media on Postgres', () => {
  it('uploads, cleans and stores a photo on disk; the post shows it; delete removes everything', async () => {
    const ready = await uploadPhoto(KABIR);
    expect(existsSync(file(`uploads/${ready.mediaId}.jpg`))).toBe(false);
    const clean = readFileSync(file(`media/${ready.mediaId}.jpg`));
    expect(clean.toString('latin1')).not.toMatch(/Exif|Kabir/);
    const served = await request(h.app).get(ready.url).expect(200);
    expect(served.headers['content-type']).toBe('image/jpeg');

    const { rows } = await h.ownerPool.query('SELECT status, width, height, ready_at FROM content.media WHERE id = $1', [
      ready.mediaId,
    ]);
    expect(rows[0]).toMatchObject({ status: 'ready', width: 8, height: 6 });

    const created = await post('/api/feed/posts', KABIR).send(postInput({ photoIds: [ready.mediaId] })).expect(201);
    expect(created.body.media).toEqual({ kind: 'photos', photos: [{ url: ready.url, alt: 'Photo 1 of 1' }] });
    const page = await request(h.app).get('/api/feed/posts?sort=new').set(as(AARAV)).expect(200);
    expect(page.body.posts[0].media.photos[0].url).toBe(ready.url);

    // As circle_content: the media rows go, their links with them (cascade), and the file.
    await request(h.app).delete(`/api/feed/posts/${created.body.id}`).set(as(KABIR)).expect(204);
    expect(await count('media')).toBe(0);
    expect(await count('post_media')).toBe(0);
    expect(existsSync(file(`media/${ready.mediaId}.jpg`))).toBe(false);
  });

  it('a photo that can’t be used rolls the post or listing back', async () => {
    const theirs = await uploadPhoto(AARAV);
    const mine = await uploadPhoto(KABIR);
    const bad = await post('/api/feed/posts', KABIR).send(postInput({ photoIds: [mine.mediaId, theirs.mediaId] }));
    expect(bad.status).toBe(400);
    expect(await count('posts')).toBe(0);
    expect(await count('post_media')).toBe(0);
    const { rows } = await h.ownerPool.query('SELECT status FROM content.media WHERE id = $1', [mine.mediaId]);
    expect(rows[0].status).toBe('ready');

    const forListing = await uploadPhoto(AARAV, 'listing');
    const badListing = await post('/api/market/listings', AARAV).send(
      listingInput({ photoIds: [forListing.mediaId, theirs.mediaId] }),
    );
    expect(badListing.status).toBe(400);
    expect(await count('listings')).toBe(0);
    expect(await count('listing_photos')).toBe(0);
  });

  it('one photo can go on one post only, even when two posts race for it', async () => {
    const ready = await uploadPhoto(KABIR);
    const results = await Promise.all([
      post('/api/feed/posts', KABIR).send(postInput({ photoIds: [ready.mediaId] })),
      post('/api/feed/posts', KABIR).send(postInput({ photoIds: [ready.mediaId] })),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(await count('posts')).toBe(1);
    expect(await count('post_media')).toBe(1);
  });

  it('fills listing photoUrls in order', async () => {
    const [a, b] = [await uploadPhoto(AARAV, 'listing'), await uploadPhoto(AARAV, 'listing')];
    const created = await post('/api/market/listings', AARAV).send(listingInput({ photoIds: [b.mediaId, a.mediaId] })).expect(201);
    expect(created.body.photoUrls).toEqual([b.url, a.url]);
    const list = await request(h.app).get('/api/market/listings').set(as(KABIR)).expect(200);
    expect(list.body[0].photoUrls).toEqual([b.url, a.url]);
  });

  it('sweeps unfinished uploads after a day', async () => {
    const t = await post('/api/media/uploads', KABIR)
      .send({ kind: 'photo', contentType: 'image/jpeg', bytes: 100, purpose: 'post' })
      .expect(201);
    h.clock.advance(24 * 60 * 60 * 1000 + 1);
    await post('/api/media/uploads', AARAV).send({ kind: 'photo', contentType: 'image/jpeg', bytes: 100, purpose: 'post' }).expect(201);
    const { rows } = await h.ownerPool.query('SELECT id FROM content.media');
    expect(rows.map((r) => r.id)).not.toContain(t.body.mediaId);
    expect(rows).toHaveLength(1);
  });
});
