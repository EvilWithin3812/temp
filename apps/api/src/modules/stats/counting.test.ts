import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { conversation, mediaReady, STAT_METRICS, uploadTicket, type StatMetric } from '@circle/shared';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  AARAV,
  createHarness,
  KABIR,
  listingInput,
  matchInput,
  MEERA,
  PUBLIC_ORIGIN,
  rideInput,
  RIYA,
  type Harness,
} from '../../testing/harness';
import { gpsJpeg } from '../../testing/jpeg';
import { mp4 } from '../../testing/mp4';
import type { Viewer } from '../auth';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const EVER = [new Date(0), new Date('2100-01-01T00:00:00Z')] as const;

/** Every non-test .ts file under src/. */
function sourceFiles(dir = SRC): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === 'testing' ? [] : sourceFiles(full);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [full] : [];
  });
}

describe('the counter registry', () => {
  it('every registered metric is counted somewhere in the API (a new entry without a count fails here)', () => {
    const code = sourceFiles().map((f) => readFileSync(f, 'utf8')).join('\n');
    const counted = new Set([...code.matchAll(/\.count\(\s*'([a-z_.]+)'/g)].map((m) => m[1]));
    const metrics = Object.keys(STAT_METRICS);
    expect(metrics.filter((m) => !counted.has(m))).toEqual([]);
    // And nothing counts a name outside the registry (the types stop it; this catches casts).
    expect([...counted].filter((m) => !metrics.includes(m!))).toEqual([]);
  });
});

/**
 * Each action adds exactly what it should, once, and nothing else. Runs the real HTTP routes on
 * the in-memory app.
 */
describe('counting where things happen', () => {
  let h: Harness;
  let kabir: Viewer;
  beforeEach(async () => {
    h = await createHarness();
    kabir = h.seeded.find((r) => r.enrollment === KABIR)!;
  });

  async function counts(): Promise<Map<string, number>> {
    return h.repos.stats.totals(...EVER);
  }

  /** Runs `action` and checks the counters moved by exactly `expected` (all others unchanged). */
  async function expectCounts(action: () => Promise<unknown>, expected: Partial<Record<StatMetric, number>>) {
    const before = await counts();
    await action();
    const after = await counts();
    const delta: Record<string, number> = {};
    for (const m of new Set([...before.keys(), ...after.keys()])) {
      const d = (after.get(m) ?? 0) - (before.get(m) ?? 0);
      if (d !== 0) delta[m] = d;
    }
    expect(delta).toEqual(expected);
  }

  const ok = (status: number) => (res: { status: number }) => expect(res.status).toBe(status);

  function putFile(ticket: { uploadUrl: string; headers: Record<string, string> }, body: Buffer) {
    return request(h.app).put(ticket.uploadUrl).set('Origin', PUBLIC_ORIGIN).set('Content-Type', ticket.headers['Content-Type']!).send(body);
  }
  async function upload(as: string, kind: 'photo' | 'video') {
    const file = kind === 'photo' ? gpsJpeg() : mp4();
    const contentType = kind === 'photo' ? 'image/jpeg' : 'video/mp4';
    const t = uploadTicket.parse((await h.post('/api/media/uploads', as, { kind, contentType, bytes: file.length, purpose: 'post' })).body);
    await putFile(t, file);
    return mediaReady.parse((await h.post(`/api/media/${t.mediaId}/complete`, as)).body);
  }

  it('counts every seeded sign-up at confirmation, and a new one once', async () => {
    expect((await counts()).get('account.created')).toBe(h.seeded.length);
    await expectCounts(() => h.staff(), { 'account.created': 1 });
  });

  it('feed: posts (by flair, anonymous), polls, photos (not covers), videos, opens on the first page only', async () => {
    const post = (as: string, body: Record<string, unknown>) => h.post('/api/feed/posts', as, { flair: 'question', text: 'Hi', anonymous: true, ...body });
    await expectCounts(async () => ok(201)(await post(KABIR, {})), { 'post.created': 1, 'post.created.anonymous': 1 });
    await expectCounts(async () => ok(201)(await post(AARAV, { anonymous: false, flair: 'event', pollOptions: ['Yes', 'No'] })), {
      'post.created': 1,
      'poll.created': 1,
    });
    const photos = [await upload(MEERA, 'photo'), await upload(MEERA, 'photo')];
    await expectCounts(async () => ok(201)(await post(MEERA, { flair: 'meme', photoIds: photos.map((p) => p.mediaId) })), {
      'post.created': 1,
      'post.created.anonymous': 1,
      'media.photo': 2,
    });
    const [video, cover] = [await upload(RIYA, 'video'), await upload(RIYA, 'photo')];
    await expectCounts(async () => ok(201)(await post(RIYA, { flair: 'meme', video: { mediaId: video.mediaId, posterId: cover.mediaId } })), {
      'post.created': 1,
      'post.created.anonymous': 1,
      'media.video': 1,
    });
    // A refused post counts nothing.
    await expectCounts(async () => ok(400)(await post(KABIR, { text: '' })), {});
    expect(await h.repos.stats.flairs('post.created', ...EVER)).toEqual([
      { flair: 'meme', n: 2 },
      { flair: 'event', n: 1 },
      { flair: 'question', n: 1 },
    ]);

    // 25 posts (through the service: no rate limit), so the feed has a second page.
    for (let i = 0; i < 25; i++) await h.services.feed.create(kabir, { flair: 'question', text: `p${i}`, anonymous: true });
    let cursor = '';
    await expectCounts(async () => {
      const res = await h.get('/api/feed/posts?sort=new', KABIR);
      cursor = res.body.nextCursor as string;
    }, { 'open.feed': 1 });
    await expectCounts(async () => ok(200)(await h.get(`/api/feed/posts?sort=new&cursor=${cursor}`, KABIR)), {});
  });

  it('feed: upvotes and saves count when they turn on, not on repeats or when taken back; votes once', async () => {
    const p = (await h.post('/api/feed/posts', KABIR, { flair: 'question', text: 'Poll', anonymous: true, pollOptions: ['A', 'B'] })).body;
    const id = p.id as string;
    await expectCounts(() => h.put(`/api/feed/posts/${id}/upvote`, AARAV), { 'post.upvoted': 1 });
    await expectCounts(() => h.put(`/api/feed/posts/${id}/upvote`, AARAV), {});
    await expectCounts(() => h.delete(`/api/feed/posts/${id}/upvote`, AARAV), {});
    await expectCounts(() => h.put(`/api/feed/posts/${id}/upvote`, AARAV), { 'post.upvoted': 1 });
    await expectCounts(() => h.put(`/api/feed/posts/${id}/save`, AARAV), { 'post.saved': 1 });
    await expectCounts(() => h.put(`/api/feed/posts/${id}/save`, AARAV), {});
    await expectCounts(() => h.delete(`/api/feed/posts/${id}/save`, AARAV), {});
    const optionId = p.poll.options[0].id as string;
    await expectCounts(async () => ok(200)(await h.post(`/api/feed/posts/${id}/vote`, AARAV, { optionId })), { 'poll.voted': 1 });
    await expectCounts(async () => ok(409)(await h.post(`/api/feed/posts/${id}/vote`, AARAV, { optionId })), {});
  });

  it('replies and reply upvotes', async () => {
    const id = (await h.post('/api/feed/posts', KABIR, { flair: 'question', text: 'Q', anonymous: true })).body.id as string;
    let replyId = '';
    await expectCounts(async () => {
      const res = await h.post(`/api/feed/posts/${id}/replies`, AARAV, { text: 'A', anonymous: true, replyToId: null });
      replyId = res.body.id as string;
    }, { 'reply.created': 1 });
    await expectCounts(() => h.put(`/api/feed/posts/${id}/replies/${replyId}/upvote`, MEERA), { 'reply.upvoted': 1 });
    await expectCounts(() => h.put(`/api/feed/posts/${id}/replies/${replyId}/upvote`, MEERA), {});
  });

  it('share previews count only real published posts', async () => {
    const id = (await h.post('/api/feed/posts', KABIR, { flair: 'question', text: 'Q', anonymous: true })).body.id as string;
    await expectCounts(() => h.get(`/p/${id}`), { 'share.opened': 1 });
    await expectCounts(() => h.get('/p/00000000-0000-4000-8000-000000000000'), {});
    await expectCounts(() => h.get('/p/not-an-id'), {});
    await h.delete(`/api/feed/posts/${id}`, KABIR);
    await expectCounts(() => h.get(`/p/${id}`), {});
  });

  it('rides: created, opened, seats filled, and the ride filling up', async () => {
    let rideId = '';
    await expectCounts(async () => {
      rideId = (await h.post('/api/rides', KABIR, rideInput(h, { seatsTotal: 3 }))).body.id as string;
    }, { 'ride.created': 1 });
    await expectCounts(() => h.get('/api/rides', AARAV), { 'open.rides': 1 });
    const accept = async (rider: string) => {
      const conversationId = (await h.post(`/api/rides/${rideId}/requests`, rider)).body.conversationId as string;
      const c = conversation.parse((await h.get(`/api/messages/${conversationId}`, KABIR)).body);
      if (c.subject.kind !== 'ride' || !c.subject.request) throw new Error('no request');
      return h.post(`/api/rides/requests/${c.subject.request.id}/accept`, KABIR);
    };
    await expectCounts(async () => ok(204)(await accept(AARAV)), { 'ride.seat_filled': 1 });
    await expectCounts(async () => ok(204)(await accept(MEERA)), { 'ride.seat_filled': 1, 'ride.full': 1 });
  });

  it('buy & sell: listings, opened, sold once', async () => {
    let id = '';
    await expectCounts(async () => {
      id = (await h.post('/api/market/listings', AARAV, listingInput())).body.id as string;
    }, { 'listing.created': 1 });
    await expectCounts(() => h.get('/api/market/listings', KABIR), { 'open.sell': 1 });
    await expectCounts(async () => ok(200)(await h.post(`/api/market/listings/${id}/sold`, AARAV)), { 'listing.sold': 1 });
    await expectCounts(async () => ok(409)(await h.post(`/api/market/listings/${id}/sold`, AARAV)), {});
  });

  it('sports: games, opened, players joined', async () => {
    let id = '';
    await expectCounts(async () => {
      id = (await h.post('/api/sports/matches', KABIR, matchInput(h))).body.id as string;
    }, { 'match.created': 1 });
    await expectCounts(() => h.get('/api/sports/matches', AARAV), { 'open.sports': 1 });
    const conversationId = (await h.post(`/api/sports/matches/${id}/requests`, AARAV)).body.conversationId as string;
    const { subject } = conversation.parse((await h.get(`/api/messages/${conversationId}`, KABIR)).body);
    if (subject.kind !== 'match' || !subject.request) throw new Error('no request');
    const requestId = subject.request.id;
    await expectCounts(async () => ok(204)(await h.post(`/api/sports/requests/${requestId}/accept`, KABIR)), {
      'match.joined': 1,
    });
  });

  it('lost & found: posts, opened, returned; the check answer is a DM message', async () => {
    const item = { kind: 'found', what: 'Earbuds', where: 'Library', when: h.clock.now().toISOString(), checkQuestion: 'Colour?', anonymous: true };
    let id = '';
    await expectCounts(async () => {
      id = (await h.post('/api/lost/items', KABIR, item)).body.id as string;
    }, { 'lost.created': 1 });
    await expectCounts(() => h.get('/api/lost/items', AARAV), { 'open.lost': 1 });
    await expectCounts(async () => ok(200)(await h.post(`/api/lost/items/${id}/conversation`, AARAV, { answer: 'Black' })), {
      'dm.message': 1,
    });
    await expectCounts(async () => ok(200)(await h.post(`/api/lost/items/${id}/resolve`, KABIR)), { 'lost.resolved': 1 });
  });

  it('DMs: each message sent, and opening the list', async () => {
    const id = (await h.post('/api/market/listings', AARAV, listingInput())).body.id as string;
    const conversationId = (await h.post(`/api/market/listings/${id}/conversation`, KABIR)).body.conversationId as string;
    await expectCounts(() => h.post(`/api/messages/${conversationId}/messages`, KABIR, { text: 'Hi' }), { 'dm.message': 1 });
    await expectCounts(() => h.post(`/api/messages/${conversationId}/messages`, AARAV, { text: 'Yes' }), { 'dm.message': 1 });
    await expectCounts(async () => ok(400)(await h.post(`/api/messages/${conversationId}/messages`, AARAV, { text: '' })), {});
    await expectCounts(() => h.get('/api/messages', KABIR), { 'open.dms': 1 });
  });

  it('a failing counter never fails the action', async () => {
    h.repos.stats.increment = async () => {
      throw new Error('database down');
    };
    const res = await h.post('/api/feed/posts', KABIR, { flair: 'question', text: 'Still works', anonymous: true });
    expect(res.status).toBe(201);
    expect((await h.get('/api/feed/posts', KABIR)).status).toBe(200);
  });
});
