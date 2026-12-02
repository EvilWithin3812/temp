import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { mediaReady, uploadTicket, type MediaPurpose, type MediaReady } from '@circle/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDevAccounts } from '../src/db/devSeed';
import { gpsJpeg } from '../src/testing/jpeg';
import { mp4, udtaWithXyz } from '../src/testing/mp4';
import { createHarness, NOW, PUBLIC_ORIGIN, type Harness } from './harness';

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

  it('a photo that can’t be used rolls the post, listing or Lost & Found item back', async () => {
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

    const forLost = await uploadPhoto(AARAV, 'lost');
    const badLost = await post('/api/lost/items', AARAV).send({
      kind: 'lost',
      what: 'Keys',
      where: 'Mess',
      when: NOW.toISOString(),
      anonymous: true,
      photoIds: [forListing.mediaId],
    });
    expect(badLost.status).toBe(400);
    expect(badLost.body.error.message).toBe('photoIds: this photo was uploaded for a listing');
    expect(await count('lost_items')).toBe(0);
    expect(await count('lost_photos')).toBe(0);
    const { rows: lostRow } = await h.ownerPool.query('SELECT status FROM content.media WHERE id = $1', [forLost.mediaId]);
    expect(lostRow[0].status).toBe('ready');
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

  it('a video: uploads to disk, checks the MP4, stores media/<id>.mp4, attaches with its cover, deletes both', async () => {
    const clip = mp4({ durationSec: 61.25, width: 720, height: 1280 });
    const t = await post('/api/media/uploads', KABIR)
      .send({ kind: 'video', contentType: 'video/mp4', bytes: clip.length, purpose: 'post' })
      .expect(201);
    const ticket = uploadTicket.parse(t.body);
    await request(h.app).put(ticket.uploadUrl).set('Origin', PUBLIC_ORIGIN).set(ticket.headers).send(clip).expect(200);
    expect(existsSync(file(`uploads/${ticket.mediaId}.mp4`))).toBe(true);
    const video = mediaReady.parse((await post(`/api/media/${ticket.mediaId}/complete`, KABIR).expect(200)).body);
    expect(video).toMatchObject({ kind: 'video', width: 720, height: 1280, durationSec: 61.25 });
    expect(existsSync(file(`uploads/${ticket.mediaId}.mp4`))).toBe(false);
    expect(readFileSync(file(`media/${ticket.mediaId}.mp4`))).toEqual(clip);
    const { rows } = await h.ownerPool.query('SELECT kind, status, duration_sec FROM content.media WHERE id = $1', [
      video.mediaId,
    ]);
    expect(rows[0]).toEqual({ kind: 'video', status: 'ready', duration_sec: 61.25 });

    const ranged = await request(h.app).get(video.url).set('Range', 'bytes=0-7').expect(206);
    expect(ranged.headers['content-type']).toBe('video/mp4');
    expect(ranged.headers['content-range']).toBe(`bytes 0-7/${clip.length}`);

    const cover = await uploadPhoto(KABIR);
    const created = await post('/api/feed/posts', KABIR)
      .send(postInput({ video: { mediaId: video.mediaId, posterId: cover.mediaId } }))
      .expect(201);
    const expected = { kind: 'video', url: video.url, posterUrl: cover.url, durationSec: 61.25, alt: 'Video, 1:01' };
    expect(created.body.media).toEqual(expected);
    const page = await request(h.app).get('/api/feed/posts?sort=new').set(as(AARAV)).expect(200);
    expect(page.body.posts[0].media).toEqual(expected);
    const links = await h.ownerPool.query('SELECT media_id, position FROM content.post_media ORDER BY position');
    expect(links.rows).toEqual([
      { media_id: video.mediaId, position: 0 },
      { media_id: cover.mediaId, position: 1 },
    ]);

    await request(h.app).delete(`/api/feed/posts/${created.body.id}`).set(as(KABIR)).expect(204);
    expect(await count('media')).toBe(0);
    expect(await count('post_media')).toBe(0);
    expect(existsSync(file(`media/${video.mediaId}.mp4`))).toBe(false);
    expect(existsSync(file(`media/${cover.mediaId}.jpg`))).toBe(false);
  });

  it('a video with a location is refused and deleted; a bad video + cover rolls the post back', async () => {
    const bad = mp4({ moovExtra: [udtaWithXyz()] });
    const t = await post('/api/media/uploads', KABIR)
      .send({ kind: 'video', contentType: 'video/mp4', bytes: bad.length, purpose: 'post' })
      .expect(201);
    await request(h.app).put(t.body.uploadUrl).set('Origin', PUBLIC_ORIGIN).set(t.body.headers).send(bad).expect(200);
    const refused = await post(`/api/media/${t.body.mediaId}/complete`, KABIR).expect(400);
    expect(refused.body.error.message).toMatch(/location data/);
    expect(existsSync(file(`uploads/${t.body.mediaId}.mp4`))).toBe(false);

    const cover = await uploadPhoto(KABIR);
    const res = await post('/api/feed/posts', KABIR).send(postInput({ video: { mediaId: t.body.mediaId, posterId: cover.mediaId } }));
    expect(res.status).toBe(400);
    expect(await count('posts')).toBe(0);
    expect(await count('post_media')).toBe(0);
  });

  it('the database refuses videos for listings and photos with a duration', async () => {
    const insert = (kind: string, purpose: string) =>
      h.ownerPool.query(
        `INSERT INTO content.media (id, author_id, kind, purpose, bytes, created_at)
         VALUES (gen_random_uuid(), gen_random_uuid(), $1, $2, 10, now())`,
        [kind, purpose],
      );
    await expect(insert('video', 'listing')).rejects.toThrow(/media_video_posts_only/);
    await expect(insert('gif', 'post')).rejects.toThrow(/check constraint/);
    await insert('photo', 'listing');
    await expect(
      h.ownerPool.query(`UPDATE content.media SET status = 'ready', width = 1, height = 1, ready_at = now(), duration_sec = 3`),
    ).rejects.toThrow(/media_photo_no_duration/);
    await insert('video', 'post');
    await expect(
      h.ownerPool.query(`UPDATE content.media SET status = 'ready', width = 1, height = 1, ready_at = now() WHERE kind = 'video'`),
    ).rejects.toThrow(/media_video_duration_when_ready/);
  });
});
