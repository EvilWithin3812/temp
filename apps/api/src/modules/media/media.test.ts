import {
  listing,
  mediaReady,
  PHOTO_MAX_BYTES,
  PHOTOS_PER_DAY,
  post,
  uploadTicket,
  type MediaPurpose,
  type MediaReady,
  type UploadTicket,
} from '@circle/shared';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AARAV, createHarness, KABIR, listingInput, PUBLIC_ORIGIN, type Harness } from '../../testing/harness';
import { gpsJpeg, jpegClaimingSize } from '../../testing/jpeg';

const UNKNOWN = '00000000-0000-4000-8000-000000000000';
const HOUR = 60 * 60 * 1000;

const uploadInput = (purpose: MediaPurpose = 'post', bytes = gpsJpeg().length) => ({
  kind: 'photo',
  contentType: 'image/jpeg',
  bytes,
  purpose,
});

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
});

async function ticketFor(as: string, purpose: MediaPurpose = 'post', bytes?: number): Promise<UploadTicket> {
  const res = await h.post('/api/media/uploads', as, uploadInput(purpose, bytes));
  expect(res.status).toBe(201);
  return uploadTicket.parse(res.body);
}

/** PUT to the ticket's link the way the browser does (its headers, no cookies). */
function putFile(ticket: UploadTicket, body: Buffer, contentType = ticket.headers['Content-Type']!) {
  return request(h.app).put(ticket.uploadUrl).set('Origin', PUBLIC_ORIGIN).set('Content-Type', contentType).send(body);
}

/** The whole phone flow: ticket → PUT → complete. */
async function uploadPhoto(as: string, purpose: MediaPurpose = 'post', file = gpsJpeg()): Promise<MediaReady> {
  const ticket = await ticketFor(as, purpose, file.length);
  expect((await putFile(ticket, file)).status).toBe(200);
  const res = await h.post(`/api/media/${ticket.mediaId}/complete`, as);
  expect(res.status).toBe(200);
  return mediaReady.parse(res.body);
}

const createPost = (as: string, extra: Record<string, unknown>) =>
  h.post('/api/feed/posts', as, { flair: 'meme', text: 'Look at this', anonymous: true, ...extra });

describe('upload tickets', () => {
  it('issues a one-time local link for an exact JPEG upload, valid 10 minutes', async () => {
    const ticket = await ticketFor(KABIR);
    expect(ticket.uploadUrl).toMatch(new RegExp(`^/api/media/local-upload/${ticket.mediaId}\\?token=[\\w-]{43}$`));
    expect(ticket.headers).toEqual({ 'Content-Type': 'image/jpeg' });
    expect(new Date(ticket.expiresAt).getTime() - h.clock.now().getTime()).toBeLessThanOrEqual(10 * 60 * 1000);
    const row = await h.repos.media.findById(ticket.mediaId);
    expect(row).toMatchObject({ status: 'requested', purpose: 'post', bytes: gpsJpeg().length, width: null });
  });

  it('rejects bad input and needs a sign-in', async () => {
    expect((await h.post('/api/media/uploads', KABIR, uploadInput('post', PHOTO_MAX_BYTES + 1))).status).toBe(400);
    expect((await h.post('/api/media/uploads', KABIR, { ...uploadInput(), contentType: 'image/png' })).status).toBe(400);
    expect((await h.post('/api/media/uploads', undefined, uploadInput())).status).toBe(401);
    expect((await h.post(`/api/media/${UNKNOWN}/complete`)).status).toBe(401);
  });

  it(`allows ${PHOTOS_PER_DAY} photos per account per day`, async () => {
    for (let i = 0; i < PHOTOS_PER_DAY; i++) await ticketFor(KABIR);
    const over = await h.post('/api/media/uploads', KABIR, uploadInput());
    expect(over.status).toBe(429);
    expect(over.body.error.message).toMatch(/^Slow down a bit, try again in \d+ (minutes|minute)\.$/);
    expect((await h.post('/api/media/uploads', AARAV, uploadInput())).status).toBe(201); // per account
    h.clock.advance(24 * HOUR);
    expect((await h.post('/api/media/uploads', KABIR, uploadInput())).status).toBe(201);
  });

  it('sweeps uploads never posted (unfinished or ready) older than a day, rows and files, on the next request', async () => {
    const old = await ticketFor(KABIR);
    await putFile(old, gpsJpeg());
    const unused = await uploadPhoto(KABIR); // ready, but the post was never made
    h.clock.advance(24 * HOUR + 1000);
    const fresh = await uploadPhoto(KABIR); // ready, still within a day
    await ticketFor(AARAV);
    expect(await h.repos.media.findById(old.mediaId)).toBeNull();
    expect(h.objects.keys()).not.toContain(`uploads/${old.mediaId}.jpg`);
    expect(await h.repos.media.findById(unused.mediaId)).toBeNull();
    expect(h.objects.keys()).not.toContain(`media/${unused.mediaId}.jpg`);
    expect(await h.repos.media.findById(fresh.mediaId)).toMatchObject({ status: 'ready' });
  });
});

describe('the local upload link (stands in for S3)', () => {
  it('works once, with the signed type and exact size, before it expires', async () => {
    const t = await ticketFor(KABIR);
    expect((await putFile(t, gpsJpeg(), 'image/png')).status).toBe(400);
    const t2 = await ticketFor(KABIR);
    expect((await putFile(t2, gpsJpeg().subarray(0, 100))).status).toBe(400);
    const t3 = await ticketFor(KABIR);
    expect((await putFile(t3, gpsJpeg())).status).toBe(200);
    expect((await putFile(t3, gpsJpeg())).status).toBe(403); // used
    const t4 = await ticketFor(KABIR);
    h.clock.advance(10 * 60 * 1000 + 1);
    expect((await putFile(t4, gpsJpeg())).status).toBe(403); // expired
    const wrongId = { ...t4, uploadUrl: t4.uploadUrl.replace(t4.mediaId, t3.mediaId) };
    expect((await putFile(wrongId, gpsJpeg())).status).toBe(403);
  });
});

describe('complete', () => {
  it('strips EXIF (GPS, camera) and serves the clean copy at /media/<id>.jpg', async () => {
    expect(gpsJpeg().toString('latin1')).toMatch(/Exif[\s\S]*Kabir Phone 12/);
    const ready = await uploadPhoto(KABIR);
    expect(ready).toEqual({ mediaId: ready.mediaId, kind: 'photo', url: `/media/${ready.mediaId}.jpg`, width: 8, height: 6 });
    // The raw upload is gone; only the clean copy is kept.
    expect(h.objects.keys()).toEqual([`media/${ready.mediaId}.jpg`]);

    const served = await request(h.app).get(ready.url).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toBe('image/jpeg');
    expect(served.headers['cache-control']).toBe('public, max-age=3600');
    const body = served.body as Buffer;
    expect(body.subarray(0, 2).toString('hex')).toBe('ffd8');
    expect(body.includes(Buffer.from([0xff, 0xe1]))).toBe(false); // no APP1
    expect(body.toString('latin1')).not.toMatch(/Exif|Kabir|PhoneMaker/);
    expect((await request(h.app).get(`/media/${UNKNOWN}.jpg`)).status).toBe(404);
    expect((await request(h.app).get('/media/../package.json')).status).toBe(404);
  });

  it('is idempotent once ready, and uploader-only', async () => {
    const ready = await uploadPhoto(KABIR);
    const again = await h.post(`/api/media/${ready.mediaId}/complete`, KABIR);
    expect(again.status).toBe(200);
    expect(again.body).toEqual(ready);
    expect((await h.post(`/api/media/${ready.mediaId}/complete`, AARAV)).status).toBe(404);
    expect((await h.post(`/api/media/${UNKNOWN}/complete`, KABIR)).status).toBe(404);
  });

  it('409 before anything was uploaded', async () => {
    const t = await ticketFor(KABIR);
    const res = await h.post(`/api/media/${t.mediaId}/complete`, KABIR);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Upload the photo first.');
  });

  it('rejects a non-JPEG, a frame over 1600 px and an oversize file, and deletes the upload', async () => {
    const png = Buffer.from('\x89PNG\r\n\x1a\n0000000000', 'latin1');
    const t1 = await ticketFor(KABIR, 'post', png.length);
    await putFile(t1, png);
    const notJpeg = await h.post(`/api/media/${t1.mediaId}/complete`, KABIR);
    expect(notJpeg.status).toBe(400);
    expect(notJpeg.body.error.message).toBe('The photo must be a JPEG.');

    const tall = jpegClaimingSize(8, 1601);
    const t2 = await ticketFor(KABIR, 'post', tall.length);
    await putFile(t2, tall);
    const tooBig = await h.post(`/api/media/${t2.mediaId}/complete`, KABIR);
    expect(tooBig.status).toBe(400);
    expect(tooBig.body.error.message).toMatch(/1600 px/);

    // S3 enforces the signed length; this guards the API against anything bigger anyway.
    const t3 = await ticketFor(KABIR);
    await h.objects.put(`uploads/${t3.mediaId}.jpg`, Buffer.alloc(PHOTO_MAX_BYTES + 1, 0xff), {
      contentType: 'image/jpeg',
      cacheControl: 'no-store',
    });
    const huge = await h.post(`/api/media/${t3.mediaId}/complete`, KABIR);
    expect(huge.status).toBe(400);
    expect(huge.body.error.message).toBe('The photo is too large.');

    expect(h.objects.keys()).toEqual([]);
    for (const t of [t1, t2, t3]) expect(await h.repos.media.findById(t.mediaId)).toMatchObject({ status: 'requested' });
  });
});

describe('photos on feed posts', () => {
  it('attaches photos in order and shows them on every post list, with alt text', async () => {
    const [a, b] = [await uploadPhoto(KABIR), await uploadPhoto(KABIR)];
    const created = await createPost(KABIR, { photoIds: [b.mediaId, a.mediaId] });
    expect(created.status).toBe(201);
    const expected = {
      kind: 'photos',
      photos: [
        { url: b.url, alt: 'Photo 1 of 2' },
        { url: a.url, alt: 'Photo 2 of 2' },
      ],
    };
    expect(post.parse(created.body).media).toEqual(expected);
    const id = created.body.id as string;
    await h.put(`/api/feed/posts/${id}/save`, AARAV);

    expect((await h.get(`/api/feed/posts/${id}`, AARAV)).body.media).toEqual(expected);
    expect((await h.get('/api/feed/posts?sort=new', AARAV)).body.posts[0].media).toEqual(expected);
    expect((await h.get('/api/feed/saved', AARAV)).body[0].media).toEqual(expected);
    expect((await h.get('/api/feed/mine', KABIR)).body[0].media).toEqual(expected);
    expect(await h.repos.media.findById(a.mediaId)).toMatchObject({ status: 'attached' });

    const plain = await createPost(KABIR, {});
    expect(plain.body).not.toHaveProperty('media');
  });

  it('refuses photos with a poll, and photos that are not ready, mine, for posts, or unused', async () => {
    const mine = await uploadPhoto(KABIR);
    const both = await createPost(KABIR, { photoIds: [mine.mediaId], pollOptions: ['Yes', 'No'] });
    expect(both.status).toBe(400);
    expect(both.body.error.message).toBe('A post can have photos or a poll, not both.');

    const theirs = await uploadPhoto(AARAV);
    const forListing = await uploadPhoto(KABIR, 'listing');
    const pending = await ticketFor(KABIR);
    const cases: [string[], RegExp][] = [
      [[theirs.mediaId], /^photoIds: unknown photo$/],
      [[UNKNOWN], /^photoIds: unknown photo$/],
      [[forListing.mediaId], /^photoIds: this photo was uploaded for a listing$/],
      [[pending.mediaId], /^photoIds: this photo has not finished uploading$/],
      [[mine.mediaId, mine.mediaId], /^photoIds: each photo can be used once$/],
    ];
    for (const [photoIds, message] of cases) {
      h.clock.advance(HOUR); // posting is limited to 5 an hour, failed tries included
      const res = await createPost(KABIR, { photoIds });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(message);
    }

    expect((await createPost(KABIR, { photoIds: [mine.mediaId] })).status).toBe(201);
    const reused = await createPost(KABIR, { photoIds: [mine.mediaId] });
    expect(reused.status).toBe(400);
    expect(reused.body.error.message).toBe('photoIds: this photo is already used');

    expect((await createPost(KABIR, { imageLabel: 'Photo' })).status).toBe(400);
  });

  it('deleting a post (author or admin) deletes its photo files and rows', async () => {
    const [a, b] = [await uploadPhoto(KABIR), await uploadPhoto(KABIR)];
    const kept = await uploadPhoto(KABIR);
    const p1 = (await createPost(KABIR, { photoIds: [a.mediaId] })).body.id as string;
    const p2 = (await createPost(KABIR, { photoIds: [b.mediaId] })).body.id as string;

    expect((await h.delete(`/api/feed/posts/${p1}`, AARAV)).status).toBe(403);
    expect(h.objects.keys()).toContain(`media/${a.mediaId}.jpg`);
    expect((await h.delete(`/api/feed/posts/${p1}`, KABIR)).status).toBe(204);
    expect(h.objects.keys()).not.toContain(`media/${a.mediaId}.jpg`);
    expect(await h.repos.media.findById(a.mediaId)).toBeNull();
    expect((await request(h.app).get(a.url)).status).toBe(404);

    await h.services.feed.adminRemove(p2);
    expect(await h.repos.media.findById(b.mediaId)).toBeNull();
    expect(h.objects.keys()).toEqual([`media/${kept.mediaId}.jpg`]);
  });
});

describe('photos on listings', () => {
  it('fills photoUrls in order; [] without photos', async () => {
    const [a, b] = [await uploadPhoto(AARAV, 'listing'), await uploadPhoto(AARAV, 'listing')];
    const created = await h.post('/api/market/listings', AARAV, listingInput({ photoIds: [a.mediaId, b.mediaId] }));
    expect(created.status).toBe(201);
    expect(listing.parse(created.body).photoUrls).toEqual([a.url, b.url]);
    expect(created.body.photoLabels).toEqual(['Calculator']);
    const plain = await h.post('/api/market/listings', AARAV, listingInput({ title: 'Lamp' }));
    expect(plain.body.photoUrls).toEqual([]);

    const all = (await h.get('/api/market/listings', KABIR)).body as { id: string; photoUrls: string[] }[];
    expect(all.find((l) => l.id === created.body.id)?.photoUrls).toEqual([a.url, b.url]);
    expect(all.find((l) => l.id === plain.body.id)?.photoUrls).toEqual([]);
  });

  it('refuses a photo uploaded for a post, or already used', async () => {
    const forPost = await uploadPhoto(AARAV, 'post');
    const wrong = await h.post('/api/market/listings', AARAV, listingInput({ photoIds: [forPost.mediaId] }));
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.message).toBe('photoIds: this photo was uploaded for a post');

    const photo = await uploadPhoto(AARAV, 'listing');
    expect((await h.post('/api/market/listings', AARAV, listingInput({ photoIds: [photo.mediaId] }))).status).toBe(201);
    expect((await h.post('/api/market/listings', AARAV, listingInput({ photoIds: [photo.mediaId] }))).status).toBe(400);
  });
});

describe('importPhoto (one-off moves, e.g. lost:move-photos)', () => {
  const lostItem = async () =>
    (
      await h.post('/api/lost/items', KABIR, {
        kind: 'lost',
        what: 'Keys',
        where: 'Mess',
        when: h.clock.now().toISOString(),
        anonymous: true,
      })
    ).body.id as string;

  it('stores the cleaned JPEG (no GPS) at media/<id>.jpg and attaches it to its owner', async () => {
    const itemId = await lostItem();
    const kabir = h.seeded.find((r) => r.enrollment === KABIR)!;
    await h.services.media.importPhoto(kabir.authorId, { purpose: 'lost', id: itemId }, gpsJpeg(), h.clock.now());

    const urls = (await h.services.media.urlsFor('lost', [itemId])).get(itemId)!;
    expect(urls).toHaveLength(1);
    const mediaId = /^\/media\/([\w-]+)\.jpg$/.exec(urls[0]!)![1]!;
    expect(await h.repos.media.findById(mediaId)).toMatchObject({
      status: 'attached',
      purpose: 'lost',
      kind: 'photo',
      authorId: kabir.authorId,
      width: 8,
      height: 6,
    });
    expect(h.objects.keys()).toEqual([`media/${mediaId}.jpg`]);
    const stored = (await h.objects.get(`media/${mediaId}.jpg`))!;
    expect(stored.subarray(0, 2).toString('hex')).toBe('ffd8');
    expect(stored.toString('latin1')).not.toMatch(/Exif|Kabir|PhoneMaker/);
    expect((await h.get(`/api/lost/items/${itemId}`, AARAV)).body.photoUrls).toEqual(urls);
  });

  it('rejects a non-JPEG with 400 and stores nothing', async () => {
    const itemId = await lostItem();
    const kabir = h.seeded.find((r) => r.enrollment === KABIR)!;
    const png = Buffer.from('\x89PNG\r\n\x1a\n0000000000', 'latin1');
    await expect(
      h.services.media.importPhoto(kabir.authorId, { purpose: 'lost', id: itemId }, png, h.clock.now()),
    ).rejects.toMatchObject({ code: 'invalid' });
    expect(h.objects.keys()).toEqual([]);
    expect((await h.services.media.urlsFor('lost', [itemId])).size).toBe(0);
  });
});

describe('media privacy', () => {
  it('stored rows, keys and URLs carry only random ids: no account id, email or enrollment', async () => {
    const ready = await uploadPhoto(KABIR);
    await createPost(KABIR, { photoIds: [ready.mediaId], anonymous: false });
    const kabir = h.seeded.find((r) => r.enrollment === KABIR)!;
    const stored = JSON.stringify([await h.repos.media.findById(ready.mediaId), h.objects.keys(), ready]);
    expect(stored).not.toContain(kabir.accountId);
    expect(stored).not.toMatch(/@|E23BBAU0107/i);
    for (const body of h.bodies) {
      expect(body).not.toContain(kabir.accountId);
      expect(body).not.toContain(kabir.authorId);
      expect(body).not.toMatch(/bennett\.edu\.in/);
    }
  });
});
