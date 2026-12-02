import {
  FEED_LIMITS,
  FEED_PAGE_SIZE,
  feedPage,
  hotScore,
  MY_LISTS_MAX,
  newPostsCount,
  post,
  type CreatePostInput,
  type FeedQueryInput,
} from '@circle/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryUnitOfWork } from '../../db/transaction';
import { accountLimitKey } from '../../http/rateLimit';
import { AARAV, createHarness, KABIR, MEERA, RIYA, type Harness } from '../../testing/harness';
import type { Viewer } from '../auth';
import { createMemoryFeedRepository } from './memoryRepository';
import { createFeedService, type FeedService } from './service';

const UNKNOWN = '00000000-0000-4000-8000-000000000000';
const MINUTE = 60 * 1000;

const input = (overrides: Partial<CreatePostInput> = {}): CreatePostInput => ({
  flair: 'question',
  text: 'Is the library open on Sunday?',
  anonymous: true,
  ...overrides,
});
const query = (overrides: Partial<FeedQueryInput> = {}): FeedQueryInput => ({ sort: 'hot', ...overrides });

describe('feed service', () => {
  let h: Harness;
  let feed: FeedService;
  let kabir: Viewer, aarav: Viewer, meera: Viewer, riya: Viewer;
  beforeEach(async () => {
    h = await createHarness();
    feed = h.services.feed;
    [kabir, aarav, meera, riya] = [KABIR, AARAV, MEERA, RIYA].map((e) => h.seeded.find((r) => r.enrollment === e)!) as [
      Viewer,
      Viewer,
      Viewer,
      Viewer,
    ];
  });
  afterEach(() => h.close());
  /** Creates a post, then moves the clock on a second, so later posts are newer. */
  const create = async (viewer: Viewer, i: CreatePostInput) => {
    const p = await feed.create(viewer, i);
    h.clock.advance(1000);
    return p;
  };

  it('creates an anonymous post, or one showing the enrollment number', async () => {
    const anon = await feed.create(kabir, input());
    expect(post.parse(anon)).toMatchObject({
      flair: 'question',
      text: 'Is the library open on Sunday?',
      author: { kind: 'anonymous' },
      createdAt: h.clock.now().toISOString(),
      replyCount: 0,
      upvotes: 0,
      upvotedByMe: false,
      savedByMe: false,
      isMine: true,
    });
    expect(anon).not.toHaveProperty('poll');
    expect(anon).not.toHaveProperty('imageLabel');
    const named = await feed.create(kabir, input({ anonymous: false }));
    expect(named.author).toEqual({ kind: 'enrollment', enrollment: KABIR });
    expect((await feed.get(aarav, named.id)).isMine).toBe(false);
  });

  it('staff and faculty always post anonymously', async () => {
    const staff = await h.staff();
    const p = await feed.create(staff, input({ anonymous: false }));
    expect(p.author).toEqual({ kind: 'anonymous' });
  });

  it('refuses photos for now', async () => {
    await expect(feed.create(kabir, input({ imageLabel: 'Photo' }))).rejects.toMatchObject({
      code: 'invalid',
      message: 'imageLabel: attach photos with photoIds.',
    });
    expect((await feed.list(kabir, query())).posts).toHaveLength(0);
  });

  it('orders Hot by upvotes against age and New by time', async () => {
    const older = await feed.create(kabir, input({ text: 'older' }));
    h.clock.advance(10 * MINUTE);
    const newer = await feed.create(kabir, input({ text: 'newer' }));
    const texts = async (sort: 'hot' | 'new') => (await feed.list(kabir, query({ sort }))).posts.map((p) => p.text);
    expect(await texts('hot')).toEqual(['newer', 'older']);
    await feed.setUpvote(aarav, older.id, true);
    await feed.setUpvote(meera, older.id, true);
    expect(await texts('hot')).toEqual(['older', 'newer']);
    expect(await texts('new')).toEqual(['newer', 'older']);
    expect(newer.upvotes).toBe(0);
  });

  it.each(['hot', 'new'] as const)('pages %s 20 at a time with no repeats', async (sort) => {
    const ids = new Set<string>();
    for (let i = 0; i < 25; i++) {
      ids.add((await feed.create(kabir, input({ text: `post ${i}` }))).id);
      if (i % 3 === 0) h.clock.advance(MINUTE); // some share a timestamp: ties break on id
    }
    const first = feedPage.parse(await feed.list(kabir, query({ sort })));
    expect(first.posts).toHaveLength(FEED_PAGE_SIZE);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await feed.list(kabir, query({ sort, cursor: first.nextCursor! }));
    expect(second.posts).toHaveLength(5);
    expect(second.nextCursor).toBeNull();
    const seen = [...first.posts, ...second.posts].map((p) => p.id);
    expect(new Set(seen)).toEqual(ids);
    expect(seen).toHaveLength(25);
  });

  it('a new post arriving between pages does not repeat or shift the next page', async () => {
    for (let i = 0; i < 21; i++) {
      await feed.create(kabir, input({ text: `post ${i}` }));
      h.clock.advance(MINUTE);
    }
    const first = await feed.list(kabir, query({ sort: 'new' }));
    await feed.create(aarav, input({ text: 'fresh' }));
    const second = await feed.list(kabir, query({ sort: 'new', cursor: first.nextCursor! }));
    expect(second.posts.map((p) => p.text)).toEqual(['post 0']);
  });

  it('rejects a bad cursor, or one from the other order', async () => {
    for (let i = 0; i < 21; i++) await feed.create(kabir, input());
    const hotCursor = (await feed.list(kabir, query({ sort: 'hot' }))).nextCursor!;
    for (const cursor of ['nope', Buffer.from('[1,"x"]').toString('base64url'), Buffer.from('{}').toString('base64url')]) {
      await expect(feed.list(kabir, query({ cursor }))).rejects.toMatchObject({ code: 'invalid' });
    }
    await expect(feed.list(kabir, query({ sort: 'new', cursor: hotCursor }))).rejects.toMatchObject({ code: 'invalid' });
  });

  it('filters by flair and by text, case-insensitively and literally', async () => {
    await create(kabir, input({ flair: 'food', text: 'Best MAGGI near Block C?' }));
    await create(kabir, input({ flair: 'rant', text: 'Mess maggi was cold again' }));
    await create(kabir, input({ flair: 'food', text: '100% worth it' }));
    const texts = async (q: Partial<FeedQueryInput>) => (await feed.list(kabir, query({ sort: 'new', ...q }))).posts.map((p) => p.text);
    expect(await texts({ flair: 'food' })).toEqual(['100% worth it', 'Best MAGGI near Block C?']);
    expect(await texts({ q: 'maggi' })).toEqual(['Mess maggi was cold again', 'Best MAGGI near Block C?']);
    expect(await texts({ flair: 'rant', q: 'maggi' })).toEqual(['Mess maggi was cold again']);
    expect(await texts({ q: '%' })).toEqual(['100% worth it']);
    expect(await texts({ q: 'nothing' })).toEqual([]);
  });

  it('only the author deletes; a removed post is gone everywhere', async () => {
    const p = await create(kabir, input());
    await feed.setUpvote(aarav, p.id, true);
    await feed.setSaved(aarav, p.id, true);
    await expect(feed.remove(aarav, p.id)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(feed.remove(kabir, UNKNOWN)).rejects.toMatchObject({ code: 'not_found' });
    await feed.remove(kabir, p.id);

    await expect(feed.remove(kabir, p.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(feed.get(aarav, p.id)).rejects.toMatchObject({ code: 'not_found' });
    for (const sort of ['hot', 'new'] as const) expect((await feed.list(aarav, query({ sort }))).posts).toEqual([]);
    expect(await feed.saved(aarav)).toEqual([]);
    expect(await feed.mine(kabir)).toEqual([]);
    await expect(feed.setUpvote(meera, p.id, true)).rejects.toMatchObject({ code: 'not_found' });
    await expect(feed.setUpvote(aarav, p.id, false)).rejects.toMatchObject({ code: 'not_found' });
    await expect(feed.setSaved(meera, p.id, true)).rejects.toMatchObject({ code: 'not_found' });
    await expect(feed.setSaved(aarav, p.id, false)).rejects.toMatchObject({ code: 'not_found' });
    expect((await h.repos.feed.findById(p.id))?.removedAt).toEqual(expect.any(Date));
  });

  it('upvotes are idempotent on and off and move the hot score', async () => {
    const p = await create(kabir, input());
    const created = (await h.repos.feed.findById(p.id))!;
    expect(created.hotScore).toBe(hotScore(0, created.createdAt));

    expect(await feed.setUpvote(aarav, p.id, true)).toMatchObject({ upvotes: 1, upvotedByMe: true });
    expect(await feed.setUpvote(aarav, p.id, true)).toMatchObject({ upvotes: 1, upvotedByMe: true });
    expect(await feed.setUpvote(meera, p.id, true)).toMatchObject({ upvotes: 2, upvotedByMe: true });
    expect((await h.repos.feed.findById(p.id))!.hotScore).toBe(hotScore(2, created.createdAt));
    expect(await feed.get(kabir, p.id)).toMatchObject({ upvotes: 2, upvotedByMe: false });

    expect(await feed.setUpvote(aarav, p.id, false)).toMatchObject({ upvotes: 1, upvotedByMe: false });
    expect(await feed.setUpvote(aarav, p.id, false)).toMatchObject({ upvotes: 1, upvotedByMe: false });
    expect(await feed.setUpvote(riya, p.id, false)).toMatchObject({ upvotes: 1 });
    expect((await h.repos.feed.findById(p.id))!.hotScore).toBe(hotScore(1, created.createdAt));
    await expect(feed.setUpvote(aarav, UNKNOWN, true)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('saves (idempotent), lists Saved most recent first and Your posts newest first', async () => {
    const a = await create(kabir, input({ text: 'a' }));
    h.clock.advance(MINUTE);
    const b = await create(kabir, input({ text: 'b' }));
    await create(meera, input({ text: 'not mine' }));

    expect(await feed.setSaved(aarav, b.id, true)).toMatchObject({ savedByMe: true });
    h.clock.advance(MINUTE);
    await feed.setSaved(aarav, a.id, true);
    h.clock.advance(MINUTE);
    await feed.setSaved(aarav, b.id, true); // already saved: keeps its place
    expect((await feed.saved(aarav)).map((p) => p.text)).toEqual(['a', 'b']);
    expect((await feed.list(aarav, query({ sort: 'new' }))).posts.map((p) => p.savedByMe)).toEqual([false, true, true]);

    expect(await feed.setSaved(aarav, a.id, false)).toMatchObject({ savedByMe: false });
    expect(await feed.setSaved(aarav, a.id, false)).toMatchObject({ savedByMe: false });
    expect((await feed.saved(aarav)).map((p) => p.text)).toEqual(['b']);
    expect(await feed.saved(kabir)).toEqual([]);
    await expect(feed.setSaved(aarav, UNKNOWN, true)).rejects.toMatchObject({ code: 'not_found' });

    expect((await feed.mine(kabir)).map((p) => [p.text, p.isMine])).toEqual([['b', true], ['a', true]]);
  });

  it('stamps every page with the server time it was read (the next "New posts ↑" since)', async () => {
    const asOf = h.clock.now().toISOString();
    expect((await feed.list(kabir, query())).asOf).toBe(asOf);
    h.clock.advance(1);
    await create(aarav, input());
    expect(await feed.newCount({ since: asOf })).toEqual({ count: 1 });
  });

  it('counts published posts newer than `since` for "New posts ↑", with the flair filter', async () => {
    const since = h.clock.now().toISOString();
    expect(await feed.newCount({ since })).toEqual({ count: 0 });
    h.clock.advance(1);
    await create(kabir, input());
    await create(aarav, input({ flair: 'food' }));
    const removed = await create(meera, input());
    await feed.remove(meera, removed.id);
    expect(await feed.newCount({ since })).toEqual({ count: 2 });
    expect(await feed.newCount({ since, flair: 'food' })).toEqual({ count: 1 });
    expect(await feed.newCount({ since: h.clock.now().toISOString() })).toEqual({ count: 0 });
  });

  it('an admin removes any post (published → removed), looking nobody up', async () => {
    const p = await create(kabir, input({ anonymous: false }));
    const accounts = h.services.accounts as unknown as Record<string, unknown>;
    const spies = Object.keys(accounts)
      .filter((k) => typeof accounts[k] === 'function')
      .map((k) => vi.spyOn(accounts as Record<string, () => unknown>, k));

    await feed.adminRemove(p.id);
    await expect(feed.adminRemove(p.id)).rejects.toMatchObject({ code: 'conflict' });
    await expect(feed.adminRemove(UNKNOWN)).rejects.toMatchObject({ code: 'not_found' });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();

    await expect(feed.get(aarav, p.id)).rejects.toMatchObject({ code: 'not_found' });
    expect((await h.repos.feed.findById(p.id))?.status).toBe('removed');
  });

  it('caps Saved and Your posts at MY_LISTS_MAX', async () => {
    for (let i = 0; i < MY_LISTS_MAX + 2; i++) {
      const p = await create(kabir, input({ text: `p${i}` }));
      await feed.setSaved(aarav, p.id, true);
    }
    expect(await feed.mine(kabir)).toHaveLength(MY_LISTS_MAX);
    expect(await feed.saved(aarav)).toHaveLength(MY_LISTS_MAX);
  });
});

describe('feed privacy', () => {
  it('never looks up anonymous authors', async () => {
    const h = await createHarness();
    const getPublicProfiles = vi.fn(h.services.accounts.getPublicProfiles);
    const feed = createFeedService({
      repo: createMemoryFeedRepository(),
      accounts: { getPublicProfiles },
      replies: h.services.threads,
      polls: h.services.polls,
      media: h.services.media,
      transaction: memoryUnitOfWork,
      stats: h.stats,
      notifications: h.services.notifications,
      now: h.clock.now,
    });
    const [kabir, aarav] = [KABIR, AARAV].map((e) => h.seeded.find((r) => r.enrollment === e)!) as [Viewer, Viewer];

    const anon = await feed.create(kabir, input());
    await feed.setUpvote(aarav, anon.id, true);
    await feed.setSaved(aarav, anon.id, true);
    await feed.get(aarav, anon.id);
    await feed.list(aarav, query());
    await feed.saved(aarav);
    await feed.mine(kabir);
    expect(getPublicProfiles).not.toHaveBeenCalled();

    h.clock.advance(1000);
    await feed.create(aarav, input({ anonymous: false }));
    const page = await feed.list(kabir, query({ sort: 'new' }));
    expect(page.posts.map((p) => p.author)).toEqual([{ kind: 'enrollment', enrollment: AARAV }, { kind: 'anonymous' }]);
    const asked = getPublicProfiles.mock.calls.flatMap(([ids]) => [...ids]);
    expect(asked).not.toContain(kabir.authorId);
    expect(new Set(asked)).toEqual(new Set([aarav.authorId]));
  });

  it('a share preview never looks up the author, named or not, and holds only flair, text and image', async () => {
    const h = await createHarness();
    const getPublicProfiles = vi.fn(h.services.accounts.getPublicProfiles);
    const feed = createFeedService({
      repo: createMemoryFeedRepository(),
      accounts: { getPublicProfiles },
      replies: h.services.threads,
      polls: h.services.polls,
      media: h.services.media,
      transaction: memoryUnitOfWork,
      stats: h.stats,
      notifications: h.services.notifications,
      now: h.clock.now,
    });
    const kabir = h.seeded.find((r) => r.enrollment === KABIR)! as Viewer;
    const named = await feed.create(kabir, input({ anonymous: false, flair: 'rant' }));
    const anon = await feed.create(kabir, input({ pollOptions: ['Yes', 'No'] }));
    getPublicProfiles.mockClear();

    expect(await feed.preview(named.id)).toEqual({ flair: 'rant', text: 'Is the library open on Sunday?', imageUrl: null });
    expect(await feed.preview(anon.id)).toEqual({ flair: 'question', text: 'Is the library open on Sunday?', imageUrl: null });
    expect(getPublicProfiles).not.toHaveBeenCalled();

    await feed.remove(kabir, named.id);
    expect(await feed.preview(named.id)).toBeNull();
    expect(await feed.preview('00000000-0000-4000-8000-000000000000')).toBeNull();
  });
});

describe('feed API', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
  });
  afterEach(() => h.close());

  it('serves every route', async () => {
    const created = await h.post('/api/feed/posts', KABIR, input({ anonymous: false }));
    expect(created.status).toBe(201);
    const id = post.parse(created.body).id;

    const page = await h.get('/api/feed/posts?sort=new&flair=question&q=library', AARAV);
    expect(page.status).toBe(200);
    expect(feedPage.parse(page.body)).toMatchObject({
      posts: [{ id, author: { kind: 'enrollment', enrollment: KABIR } }],
      nextCursor: null,
      asOf: expect.any(String),
    });
    expect((await h.get('/api/feed/posts', AARAV)).body.posts).toHaveLength(1); // sort defaults to hot
    expect((await h.get(`/api/feed/posts/${id}`, AARAV)).body).toMatchObject({ id, isMine: false });

    expect((await h.put(`/api/feed/posts/${id}/upvote`, AARAV)).body).toMatchObject({ upvotes: 1, upvotedByMe: true });
    expect((await h.delete(`/api/feed/posts/${id}/upvote`, AARAV)).body).toMatchObject({ upvotes: 0, upvotedByMe: false });
    expect((await h.put(`/api/feed/posts/${id}/save`, AARAV)).body).toMatchObject({ savedByMe: true });
    expect((await h.get('/api/feed/saved', AARAV)).body).toEqual([expect.objectContaining({ id })]);
    expect((await h.delete(`/api/feed/posts/${id}/save`, AARAV)).body).toMatchObject({ savedByMe: false });
    expect((await h.get('/api/feed/mine', KABIR)).body).toEqual([expect.objectContaining({ id })]);

    expect((await h.delete(`/api/feed/posts/${id}`, AARAV)).status).toBe(403);
    expect((await h.delete(`/api/feed/posts/${id}`, KABIR)).status).toBe(204);
    expect((await h.get(`/api/feed/posts/${id}`, AARAV)).status).toBe(404);
  });

  it('serves the new-posts count without colliding with /posts/:id', async () => {
    const since = h.clock.now().toISOString();
    h.clock.advance(1); // strictly after `since`
    await h.post('/api/feed/posts', KABIR, input());
    const res = await h.get(`/api/feed/posts/new-count?since=${since}`, AARAV);
    expect(res.status).toBe(200);
    expect(newPostsCount.parse(res.body)).toEqual({ count: 1 });
    expect((await h.get(`/api/feed/posts/new-count?since=${since}&flair=food`, AARAV)).body).toEqual({ count: 0 });
    expect((await h.get('/api/feed/posts/new-count', AARAV)).status).toBe(400);
    expect((await h.get('/api/feed/posts/new-count?since=yesterday', AARAV)).status).toBe(400);
    expect((await h.get(`/api/feed/posts/new-count?since=${since}&flair=marketplace`, AARAV)).status).toBe(400);
    expect((await h.get(`/api/feed/posts/new-count?since=${since}`)).status).toBe(401);
  });

  it('validates input and needs a signed-in user', async () => {
    expect((await h.get('/api/feed/posts')).status).toBe(401);
    expect((await h.get('/api/feed/posts?sort=top', KABIR)).status).toBe(400);
    expect((await h.get('/api/feed/posts?flair=marketplace', KABIR)).status).toBe(400);
    expect((await h.get('/api/feed/posts?cursor=garbage', KABIR)).body.error.code).toBe('invalid');
    expect((await h.get('/api/feed/posts/not-a-uuid', KABIR)).status).toBe(400);
    expect((await h.post('/api/feed/posts', KABIR, input({ text: ' ' }))).status).toBe(400);
    expect((await h.post('/api/feed/posts', KABIR, { ...input(), flair: 'nope' })).status).toBe(400);
    const photo = await h.post('/api/feed/posts', KABIR, input({ imageLabel: 'Photo' }));
    expect(photo.status).toBe(400);
    expect(photo.body.error.message).toBe('imageLabel: attach photos with photoIds.');
    expect((await h.post('/api/feed/posts', KABIR, input({ pollOptions: ['Yes'] }))).status).toBe(400);
    expect((await h.post('/api/feed/posts', KABIR, { ...input({ pollOptions: ['Yes', 'No'] }), pollDays: 2 })).status).toBe(400);
  });

  it('limits posts to 5 an hour per account', async () => {
    for (let i = 0; i < FEED_LIMITS.postsPerHour; i++) {
      expect((await h.post('/api/feed/posts', KABIR, input())).status).toBe(201);
    }
    const over = await h.post('/api/feed/posts', KABIR, input());
    expect(over.status).toBe(429);
    expect(over.body.error).toEqual({ code: 'rate_limited', message: expect.stringMatching(/^Slow down a bit, try again in \d+ minutes\.$/) });
    expect(Number(over.headers['retry-after'])).toBeGreaterThan(3500);
    expect(Number(over.headers['retry-after'])).toBeLessThanOrEqual(3600);
    // Per account: someone else can still post.
    expect((await h.post('/api/feed/posts', AARAV, input())).status).toBe(201);
  });

  it('counts upvotes and taking them back against one hourly budget', async () => {
    const id = (await h.post('/api/feed/posts', KABIR, input())).body.id as string;
    const key = accountLimitKey('feed-upvote', h.seeded.find((r) => r.enrollment === AARAV)!.accountId);
    await h.put(`/api/feed/posts/${id}/upvote`, AARAV);
    await h.delete(`/api/feed/posts/${id}/upvote`, AARAV);
    // Jump to the edge of the budget instead of sending 300 requests.
    expect(h.rateLimits.hitsOf(key)).toBe(2);
    for (let i = 2; i < FEED_LIMITS.upvotesPerHour; i++) await h.rateLimits.hit(key, 3600);
    const over = await h.put(`/api/feed/posts/${id}/upvote`, AARAV);
    expect(over.status).toBe(429);
    expect(over.body.error.message).toBe('Slow down a bit, try again in 60 minutes.');
  });
});
