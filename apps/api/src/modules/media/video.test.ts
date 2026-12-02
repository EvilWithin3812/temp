import {
  mediaReady,
  post,
  uploadTicket,
  VIDEO_MAX_BYTES,
  VIDEO_MAX_EDGE,
  VIDEO_MAX_SEC,
  VIDEOS_PER_DAY,
  type MediaReady,
  type UploadTicket,
} from '@circle/shared';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AARAV, createHarness, KABIR, PUBLIC_ORIGIN, type Harness } from '../../testing/harness';
import { gpsJpeg } from '../../testing/jpeg';
import { appleMeta, mp4, udtaWithXyz } from '../../testing/mp4';

const UNKNOWN = '00000000-0000-4000-8000-000000000000';
const HOUR = 60 * 60 * 1000;

const videoInput = (bytes: number) => ({ kind: 'video', contentType: 'video/mp4', bytes, purpose: 'post' });
const photoInput = (bytes = gpsJpeg().length) => ({ kind: 'photo', contentType: 'image/jpeg', bytes, purpose: 'post' });

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
});

async function videoTicket(as: string, bytes: number): Promise<UploadTicket> {
  const res = await h.post('/api/media/uploads', as, videoInput(bytes));
  expect(res.status).toBe(201);
  return uploadTicket.parse(res.body);
}

function putFile(ticket: UploadTicket, body: Buffer, contentType = ticket.headers['Content-Type']!) {
  return request(h.app).put(ticket.uploadUrl).set('Origin', PUBLIC_ORIGIN).set('Content-Type', contentType).send(body);
}

/** ticket → PUT → complete; returns the complete response. */
async function sendVideo(as: string, file: Buffer) {
  const ticket = await videoTicket(as, file.length);
  expect((await putFile(ticket, file)).status).toBe(200);
  return { ticket, res: await h.post(`/api/media/${ticket.mediaId}/complete`, as) };
}

async function uploadVideo(as: string, file = mp4()): Promise<MediaReady> {
  const { res } = await sendVideo(as, file);
  expect(res.status).toBe(200);
  return mediaReady.parse(res.body);
}

async function uploadPhoto(as: string): Promise<MediaReady> {
  const t = uploadTicket.parse((await h.post('/api/media/uploads', as, photoInput())).body);
  await putFile(t, gpsJpeg());
  return mediaReady.parse((await h.post(`/api/media/${t.mediaId}/complete`, as)).body);
}

const createPost = (as: string, extra: Record<string, unknown>) =>
  h.post('/api/feed/posts', as, { flair: 'meme', text: 'Watch this', anonymous: true, ...extra });

/** GET a served file as raw bytes. */
const fetchFile = (url: string, range?: string) => {
  let req = request(h.app).get(url);
  if (range) req = req.set('Range', range);
  return req.buffer(true).parse((res, cb) => {
    const chunks: Buffer[] = [];
    res.on('data', (c: Buffer) => chunks.push(c));
    res.on('end', () => cb(null, Buffer.concat(chunks)));
  });
};

describe('video upload tickets', () => {
  it('issues a one-time link for an exact video/mp4 upload to uploads/<id>.mp4', async () => {
    const ticket = await videoTicket(KABIR, 1000);
    expect(ticket.headers).toEqual({ 'Content-Type': 'video/mp4' });
    expect(await h.repos.media.findById(ticket.mediaId)).toMatchObject({
      kind: 'video',
      status: 'requested',
      purpose: 'post',
      bytes: 1000,
      durationSec: null,
    });
    // The link takes only video/mp4 of that length, once.
    expect((await putFile(ticket, Buffer.alloc(1000), 'image/jpeg')).status).toBe(400);
    const t2 = await videoTicket(KABIR, 1000);
    expect((await putFile(t2, Buffer.alloc(999))).status).toBe(400);
    const t3 = await videoTicket(KABIR, 1000);
    expect((await putFile(t3, Buffer.alloc(1000))).status).toBe(200);
    expect(h.objects.keys()).toEqual([`uploads/${t3.mediaId}.mp4`]);
  });

  it('rejects videos for listings, over VIDEO_MAX_BYTES, or of another type', async () => {
    const bad = [
      { ...videoInput(1000), purpose: 'listing' },
      videoInput(VIDEO_MAX_BYTES + 1),
      { ...videoInput(1000), contentType: 'video/quicktime' },
      { ...videoInput(1000), contentType: 'image/jpeg' },
    ];
    for (const body of bad) expect((await h.post('/api/media/uploads', KABIR, body)).status).toBe(400);
    expect((await h.post('/api/media/uploads', undefined, videoInput(1000))).status).toBe(401);
  });

  it(`allows ${VIDEOS_PER_DAY} videos per account per day, counted apart from photos`, async () => {
    for (let i = 0; i < VIDEOS_PER_DAY; i++) await videoTicket(KABIR, 1000);
    expect((await h.post('/api/media/uploads', KABIR, videoInput(1000))).status).toBe(429);
    expect((await h.post('/api/media/uploads', KABIR, photoInput())).status).toBe(201); // photos unaffected
    expect((await h.post('/api/media/uploads', AARAV, videoInput(1000))).status).toBe(201); // per account
    h.clock.advance(24 * HOUR);
    expect((await h.post('/api/media/uploads', KABIR, videoInput(1000))).status).toBe(201);
  });
});

describe('completing a video', () => {
  it('reads duration and size, stores media/<id>.mp4 and drops the raw upload', async () => {
    const file = mp4({ durationSec: 42.4, width: 1280, height: 720 });
    const ready = await uploadVideo(KABIR, file);
    expect(ready).toEqual({
      mediaId: ready.mediaId,
      kind: 'video',
      url: `/media/${ready.mediaId}.mp4`,
      width: 1280,
      height: 720,
      durationSec: 42.4,
    });
    expect(h.objects.keys()).toEqual([`media/${ready.mediaId}.mp4`]);
    expect(await h.objects.get(`media/${ready.mediaId}.mp4`)).toEqual(file); // stored as checked, not re-encoded
    expect(await h.repos.media.findById(ready.mediaId)).toMatchObject({ status: 'ready', durationSec: 42.4 });
  });

  it('serves it as video/mp4 with byte ranges, so the player can seek', async () => {
    const file = mp4();
    const ready = await uploadVideo(KABIR, file);
    const whole = await fetchFile(ready.url);
    expect(whole.status).toBe(200);
    expect(whole.headers['content-type']).toBe('video/mp4');
    expect(whole.headers['accept-ranges']).toBe('bytes');
    expect(whole.headers['cache-control']).toBe('public, max-age=3600');
    expect(whole.body).toEqual(file);

    const part = await fetchFile(ready.url, 'bytes=4-11');
    expect(part.status).toBe(206);
    expect(part.headers['content-range']).toBe(`bytes 4-11/${file.length}`);
    expect((part.body as Buffer).toString('latin1')).toBe('ftypisom');
    const tail = await fetchFile(ready.url, 'bytes=-10');
    expect(tail.status).toBe(206);
    expect(tail.body).toEqual(file.subarray(file.length - 10));

    const outside = await fetchFile(ready.url, `bytes=${file.length + 10}-`);
    expect(outside.status).toBe(416);
    expect(outside.headers['content-range']).toBe(`bytes */${file.length}`);

    expect((await request(h.app).get(`/media/${ready.mediaId}.jpg`)).status).toBe(404); // a video isn't a jpg
    expect((await request(h.app).get(`/media/${ready.mediaId}.mov`)).status).toBe(404);
  });

  it('is idempotent once ready, uploader-only, and 409 before the upload', async () => {
    const ready = await uploadVideo(KABIR);
    const again = await h.post(`/api/media/${ready.mediaId}/complete`, KABIR);
    expect(again.status).toBe(200);
    expect(again.body).toEqual(ready);
    expect((await h.post(`/api/media/${ready.mediaId}/complete`, AARAV)).status).toBe(404);
    expect((await h.post(`/api/media/${UNKNOWN}/complete`, KABIR)).status).toBe(404);

    const t = await videoTicket(KABIR, 1000);
    const early = await h.post(`/api/media/${t.mediaId}/complete`, KABIR);
    expect(early.status).toBe(409);
    expect(early.body.error.message).toBe('Upload the video first.');
  });

  it('rejects a non-MP4, a location, too long, too large a frame, and deletes the upload', async () => {
    const cases: [Buffer, RegExp][] = [
      [gpsJpeg(), /must be an MP4/],
      [Buffer.from('garbage that is not a box tree'), /must be an MP4/],
      [mp4({ moovExtra: [udtaWithXyz()] }), /location data/],
      [mp4({ moovExtra: [appleMeta(['com.apple.quicktime.location.ISO6709'])] }), /location data/],
      [mp4({ durationSec: VIDEO_MAX_SEC + 1 }), /too long: at most 2 minutes/],
      [mp4({ width: VIDEO_MAX_EDGE + 9, height: 720 }), new RegExp(`at most ${VIDEO_MAX_EDGE} px`)],
      [mp4({ width: 720, height: 1920 }), /too big/],
    ];
    const ids: string[] = [];
    for (const [file, message] of cases) {
      h.clock.advance(24 * HOUR); // the daily video limit; the sweep only takes rows older than a day
      const { ticket, res } = await sendVideo(KABIR, file);
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(message);
      ids.push(ticket.mediaId);
    }
    expect(h.objects.keys()).toEqual([]);
    expect(await h.repos.media.findById(ids.at(-1)!)).toMatchObject({ status: 'requested' });
  });

  it('allows encoder rounding: a few pixels over 1280 and a fraction of a second over 2 minutes', async () => {
    const ready = await uploadVideo(KABIR, mp4({ width: VIDEO_MAX_EDGE + 8, height: 720, durationSec: VIDEO_MAX_SEC + 0.04 }));
    expect(ready).toMatchObject({ width: VIDEO_MAX_EDGE + 8, durationSec: VIDEO_MAX_SEC + 0.04 });
  });

  it('rejects an oversize object even if it got to storage (S3 enforces the signed length)', async () => {
    const t = await videoTicket(KABIR, 1000);
    await h.objects.put(`uploads/${t.mediaId}.mp4`, Buffer.alloc(VIDEO_MAX_BYTES + 1), {
      contentType: 'video/mp4',
      cacheControl: 'no-store',
    });
    const res = await h.post(`/api/media/${t.mediaId}/complete`, KABIR);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('The video is too large.');
    expect(h.objects.keys()).toEqual([]);
  });
});

describe('videos on feed posts', () => {
  it('attaches a video and its cover; every post list shows them with duration and alt text', async () => {
    const video = await uploadVideo(KABIR, mp4({ durationSec: 42.4 }));
    const cover = await uploadPhoto(KABIR);
    const created = await createPost(KABIR, { video: { mediaId: video.mediaId, posterId: cover.mediaId } });
    expect(created.status).toBe(201);
    const expected = { kind: 'video', url: video.url, posterUrl: cover.url, durationSec: 42.4, alt: 'Video, 0:42' };
    expect(post.parse(created.body).media).toEqual(expected);
    const id = created.body.id as string;
    await h.put(`/api/feed/posts/${id}/save`, AARAV);
    expect((await h.get(`/api/feed/posts/${id}`, AARAV)).body.media).toEqual(expected);
    expect((await h.get('/api/feed/posts?sort=new', AARAV)).body.posts[0].media).toEqual(expected);
    expect((await h.get('/api/feed/saved', AARAV)).body[0].media).toEqual(expected);
    expect((await h.get('/api/feed/mine', KABIR)).body[0].media).toEqual(expected);
    for (const m of [video, cover]) expect(await h.repos.media.findById(m.mediaId)).toMatchObject({ status: 'attached' });
  });

  it('formats long durations as m:ss', async () => {
    const video = await uploadVideo(KABIR, mp4({ durationSec: 119.6 }));
    const cover = await uploadPhoto(KABIR);
    const created = await createPost(KABIR, { video: { mediaId: video.mediaId, posterId: cover.mediaId } });
    expect(created.body.media.alt).toBe('Video, 2:00');
  });

  it('refuses a video with photos, a poll or an imageLabel', async () => {
    const video = await uploadVideo(KABIR);
    const cover = await uploadPhoto(KABIR);
    const photo = await uploadPhoto(KABIR);
    const v = { mediaId: video.mediaId, posterId: cover.mediaId };
    const cases: [Record<string, unknown>, string][] = [
      [{ video: v, photoIds: [photo.mediaId] }, 'A post can have photos or a video, not both.'],
      [{ video: v, pollOptions: ['Yes', 'No'] }, 'A post can have a video or a poll, not both.'],
      [{ video: v, imageLabel: 'Clip' }, 'imageLabel: attach photos with photoIds.'],
    ];
    for (const [extra, message] of cases) {
      const res = await createPost(KABIR, extra);
      expect(res.status).toBe(400);
      expect(res.body.error.message).toBe(message);
    }
    expect(await h.repos.media.findById(video.mediaId)).toMatchObject({ status: 'ready' });
  });

  it('refuses swapped kinds, someone else’s or unfinished uploads, the same id twice, and reuse', async () => {
    const video = await uploadVideo(KABIR);
    const cover = await uploadPhoto(KABIR);
    const otherVideo = await uploadVideo(KABIR);
    const theirCover = await uploadPhoto(AARAV);
    const pending = await videoTicket(KABIR, 1000);
    const cases: [{ mediaId: string; posterId: string }, string][] = [
      [{ mediaId: cover.mediaId, posterId: video.mediaId }, 'video: the video is a photo upload'],
      [{ mediaId: video.mediaId, posterId: otherVideo.mediaId }, 'video: the cover is a video upload'],
      [{ mediaId: video.mediaId, posterId: theirCover.mediaId }, 'video: unknown cover'],
      [{ mediaId: UNKNOWN, posterId: cover.mediaId }, 'video: unknown video'],
      [{ mediaId: pending.mediaId, posterId: cover.mediaId }, 'video: the video has not finished uploading'],
      [{ mediaId: video.mediaId, posterId: video.mediaId }, 'video: the cover must be its own photo upload'],
    ];
    for (const [v, message] of cases) {
      h.clock.advance(HOUR); // posting is limited to 5 an hour, failed tries included
      const res = await createPost(KABIR, { video: v });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toBe(message);
    }

    // A video can't sneak in as a photo.
    h.clock.advance(HOUR);
    const asPhoto = await createPost(KABIR, { photoIds: [video.mediaId] });
    expect(asPhoto.body.error.message).toBe('photoIds: this photo is a video upload');

    h.clock.advance(HOUR);
    expect((await createPost(KABIR, { video: { mediaId: video.mediaId, posterId: cover.mediaId } })).status).toBe(201);
    const cover2 = await uploadPhoto(KABIR);
    const reused = await createPost(KABIR, { video: { mediaId: video.mediaId, posterId: cover2.mediaId } });
    expect(reused.status).toBe(400);
    expect(reused.body.error.message).toBe('video: the video is already used');
    const reusedCover = await createPost(KABIR, { video: { mediaId: otherVideo.mediaId, posterId: cover.mediaId } });
    expect(reusedCover.body.error.message).toBe('video: the cover is already used');
  });

  it('deleting the post (author or admin) deletes the video and cover files and rows', async () => {
    const [v1, c1, v2, c2] = [await uploadVideo(KABIR), await uploadPhoto(KABIR), await uploadVideo(KABIR), await uploadPhoto(KABIR)];
    const p1 = (await createPost(KABIR, { video: { mediaId: v1.mediaId, posterId: c1.mediaId } })).body.id as string;
    const p2 = (await createPost(KABIR, { video: { mediaId: v2.mediaId, posterId: c2.mediaId } })).body.id as string;

    expect((await h.delete(`/api/feed/posts/${p1}`, KABIR)).status).toBe(204);
    for (const m of [v1, c1]) expect(await h.repos.media.findById(m.mediaId)).toBeNull();
    expect((await request(h.app).get(v1.url)).status).toBe(404);
    expect((await request(h.app).get(c1.url)).status).toBe(404);

    await h.services.feed.adminRemove(p2);
    for (const m of [v2, c2]) expect(await h.repos.media.findById(m.mediaId)).toBeNull();
    expect(h.objects.keys()).toEqual([]);
  });

  it('stores and serves only random ids', async () => {
    const video = await uploadVideo(KABIR);
    const cover = await uploadPhoto(KABIR);
    await createPost(KABIR, { video: { mediaId: video.mediaId, posterId: cover.mediaId }, anonymous: false });
    const kabir = h.seeded.find((r) => r.enrollment === KABIR)!;
    for (const body of h.bodies) {
      expect(body).not.toContain(kabir.accountId);
      expect(body).not.toContain(kabir.authorId);
    }
    expect(h.objects.keys().join()).not.toMatch(/E23BBAU0107|@/);
  });
});
