import { FEED_LIMITS, reply, type CreatePostInput, type CreateReplyInput, type Reply } from '@circle/shared';
import { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testEnv } from '../../../test/env';
import { AARAV, createHarness, DEV, KABIR, MEERA, RIYA, type Harness } from '../../testing/harness';
import type { Viewer } from '../auth';
import { createPostLookup } from '../feed';
import { createMemoryThreadsRepository } from './memoryRepository';
import { createThreadsService, type ThreadsService } from './service';

const UNKNOWN = '00000000-0000-4000-8000-000000000000';
const postInput = (overrides: Partial<CreatePostInput> = {}): CreatePostInput => ({
  flair: 'question',
  text: 'Is the library open on Sunday?',
  anonymous: true,
  ...overrides,
});
const answer = (overrides: Partial<CreateReplyInput> = {}): CreateReplyInput => ({
  replyToId: null,
  text: 'Yes, till 2 am',
  anonymous: true,
  ...overrides,
});

describe('threads service', () => {
  let h: Harness;
  let threads: ThreadsService;
  let kabir: Viewer, aarav: Viewer, meera: Viewer, riya: Viewer, dev: Viewer;
  let postId: string;
  beforeEach(async () => {
    h = await createHarness();
    threads = h.services.threads;
    [kabir, aarav, meera, riya, dev] = [KABIR, AARAV, MEERA, RIYA, DEV].map(
      (e) => h.seeded.find((r) => r.enrollment === e)!,
    ) as [Viewer, Viewer, Viewer, Viewer, Viewer];
    postId = (await h.services.feed.create(kabir, postInput())).id;
  });
  afterEach(() => h.close());
  /** Replies, then moves the clock on a second, so later replies are newer. */
  const say = async (viewer: Viewer, i: Partial<CreateReplyInput> = {}, onPost = postId): Promise<Reply> => {
    const r = await threads.create(viewer, onPost, answer(i));
    h.clock.advance(1000);
    return reply.parse(r);
  };

  it('labels anonymous repliers Anon 1, 2… in order of their first reply, stable after', async () => {
    const a1 = await say(aarav);
    const m1 = await say(meera);
    const a2 = await say(aarav, { text: 'again' });
    const r1 = await say(riya);
    expect([a1, m1, a2, r1].map((r) => r.author)).toEqual([
      { kind: 'anon_label', label: 1 },
      { kind: 'anon_label', label: 2 },
      { kind: 'anon_label', label: 1 },
      { kind: 'anon_label', label: 3 },
    ]);
    expect(a1).toMatchObject({ isOp: false, isMine: true, deleted: false, upvotes: 0, upvotedByMe: false, parentId: null, replyingTo: null });
    // A named reply doesn't take a label; a later anonymous one does, and keeps it.
    const d1 = await say(dev, { anonymous: false });
    expect(d1.author).toEqual({ kind: 'enrollment', enrollment: DEV });
    expect((await say(dev)).author).toEqual({ kind: 'anon_label', label: 4 });
    expect((await threads.list(riya, postId, 'newest')).map((r) => r.author)).toContainEqual({ kind: 'anon_label', label: 4 });
  });

  it('labels are per post: they never show that two threads share an author', async () => {
    const other = (await h.services.feed.create(meera, postInput({ text: 'Other thread' }))).id;
    await say(riya, {}, other);
    expect((await say(aarav, {}, other)).author).toEqual({ kind: 'anon_label', label: 2 });
    expect((await say(aarav)).author).toEqual({ kind: 'anon_label', label: 1 });
  });

  it('the post author is OP: Anonymous when anonymous, else the enrollment number', async () => {
    const anon = await say(kabir);
    expect(anon).toMatchObject({ author: { kind: 'anonymous' }, isOp: true });
    expect((await say(aarav)).author).toEqual({ kind: 'anon_label', label: 1 });
    const namedPost = (await h.services.feed.create(kabir, postInput({ text: 'Named post', anonymous: false }))).id;
    expect(await say(kabir, { anonymous: false }, namedPost)).toMatchObject({ author: { kind: 'enrollment', enrollment: KABIR }, isOp: true });
  });

  it('never marks a named reply OP on an anonymous post (that would unmask the post)', async () => {
    const named = await say(kabir, { anonymous: false });
    expect(named).toMatchObject({ author: { kind: 'enrollment', enrollment: KABIR }, isOp: false });
  });

  it('staff and faculty always reply anonymously', async () => {
    const staff = await h.staff();
    expect((await say(staff, { anonymous: false })).author).toEqual({ kind: 'anon_label', label: 1 });
  });

  it('stays flat: a reply to a reply sits under its first-level reply, with replyingTo', async () => {
    const top = await say(aarav);
    const child = await say(meera, { replyToId: top.id });
    const grandchild = await say(kabir, { replyToId: child.id, anonymous: false });
    expect(child).toMatchObject({ parentId: top.id, replyingTo: { author: { kind: 'anon_label', label: 1 }, isOp: false } });
    expect(grandchild).toMatchObject({ parentId: top.id, replyingTo: { author: { kind: 'anon_label', label: 2 }, isOp: false } });
    const toNamed = await say(aarav, { replyToId: grandchild.id });
    expect(toNamed.replyingTo).toEqual({ author: { kind: 'enrollment', enrollment: KABIR }, isOp: false });
  });

  it('refuses replyToId outside this thread, and unknown or removed posts', async () => {
    const other = (await h.services.feed.create(meera, postInput())).id;
    const elsewhere = await say(aarav, {}, other);
    for (const replyToId of [elsewhere.id, UNKNOWN, 'not-a-uuid']) {
      await expect(threads.create(riya, postId, answer({ replyToId }))).rejects.toMatchObject({ code: 'invalid' });
    }
    await expect(threads.create(riya, UNKNOWN, answer())).rejects.toMatchObject({ code: 'not_found' });
    await expect(threads.list(riya, UNKNOWN, 'top')).rejects.toMatchObject({ code: 'not_found' });
    await h.services.feed.remove(meera, other);
    await expect(threads.create(riya, other, answer())).rejects.toMatchObject({ code: 'not_found', message: 'Post not found' });
    await expect(threads.list(riya, other, 'top')).rejects.toMatchObject({ code: 'not_found' });
  });

  it('sorts first-level replies by Top or Newest; children always oldest first', async () => {
    const a = await say(aarav, { text: 'a' });
    const b = await say(meera, { text: 'b' });
    const c = await say(riya, { text: 'c' });
    await say(kabir, { text: 'b2', replyToId: b.id });
    await say(aarav, { text: 'b1-late', replyToId: b.id });
    await say(dev, { text: 'a1', replyToId: a.id });
    await threads.setUpvote(kabir, postId, b.id, true);
    await threads.setUpvote(dev, postId, b.id, true);
    await threads.setUpvote(kabir, postId, c.id, true);
    const texts = async (sort: 'top' | 'newest') => (await threads.list(kabir, postId, sort)).map((r) => r.text);
    expect(await texts('top')).toEqual(['b', 'b2', 'b1-late', 'c', 'a', 'a1']);
    expect(await texts('newest')).toEqual(['c', 'b', 'b2', 'b1-late', 'a', 'a1']);
    // Equal upvotes: oldest first.
    await threads.setUpvote(kabir, postId, a.id, true);
    expect((await texts('top')).slice(3)).toEqual(['a', 'a1', 'c']);
  });

  it('only the author deletes; a deleted reply keeps its place, label and children', async () => {
    const top = await say(aarav, { text: 'secret' });
    await threads.setUpvote(meera, postId, top.id, true);
    const child = await say(meera, { replyToId: top.id });
    await expect(threads.remove(meera, postId, top.id)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(threads.remove(aarav, postId, UNKNOWN)).rejects.toMatchObject({ code: 'not_found' });
    const other = (await h.services.feed.create(meera, postInput())).id;
    await expect(threads.remove(aarav, other, top.id)).rejects.toMatchObject({ code: 'not_found' });
    await threads.remove(aarav, postId, top.id);
    await expect(threads.remove(aarav, postId, top.id)).rejects.toMatchObject({ code: 'not_found' });

    const list = await threads.list(riya, postId, 'top');
    expect(list.map((r) => r.id)).toEqual([top.id, child.id]);
    expect(list[0]).toMatchObject({ deleted: true, text: '', author: { kind: 'anon_label', label: 1 }, upvotes: 1 });
    expect(JSON.stringify(list)).not.toContain('secret');
    // Replying to a deleted reply is allowed.
    expect((await say(riya, { replyToId: top.id })).replyingTo).toEqual({ author: { kind: 'anon_label', label: 1 }, isOp: false });
    // Upvoting it either way is not.
    for (const on of [true, false]) {
      await expect(threads.setUpvote(meera, postId, top.id, on)).rejects.toMatchObject({ code: 'not_found', message: 'This reply was deleted.' });
    }
  });

  it('upvotes are idempotent on and off', async () => {
    const r = await say(aarav);
    expect(await threads.setUpvote(meera, postId, r.id, true)).toMatchObject({ upvotes: 1, upvotedByMe: true });
    expect(await threads.setUpvote(meera, postId, r.id, true)).toMatchObject({ upvotes: 1, upvotedByMe: true });
    expect(await threads.setUpvote(riya, postId, r.id, true)).toMatchObject({ upvotes: 2 });
    expect(await threads.setUpvote(meera, postId, r.id, false)).toMatchObject({ upvotes: 1, upvotedByMe: false });
    expect(await threads.setUpvote(meera, postId, r.id, false)).toMatchObject({ upvotes: 1, upvotedByMe: false });
    expect((await threads.list(riya, postId, 'top'))[0]).toMatchObject({ upvotes: 1, upvotedByMe: true, isMine: false });
    await expect(threads.setUpvote(meera, postId, UNKNOWN, true)).rejects.toMatchObject({ code: 'not_found', message: 'Reply not found' });
  });

  it('counts published replies on the post card', async () => {
    const r = await say(aarav);
    await say(meera, { replyToId: r.id });
    expect((await h.services.feed.get(riya, postId)).replyCount).toBe(2);
    await threads.remove(aarav, postId, r.id);
    expect((await h.services.feed.list(riya, { sort: 'new' })).posts[0]?.replyCount).toBe(1);
    expect(await threads.countFor([postId, UNKNOWN])).toEqual(new Map([[postId, 1], [UNKNOWN, 0]]));
  });

  it('an admin removes any reply (published → removed), looking nobody up', async () => {
    const top = await say(aarav, { text: 'harmful', anonymous: false });
    const child = await say(meera, { replyToId: top.id });
    const accounts = h.services.accounts as unknown as Record<string, unknown>;
    const spies = Object.keys(accounts)
      .filter((k) => typeof accounts[k] === 'function')
      .map((k) => vi.spyOn(accounts as Record<string, () => unknown>, k));

    await threads.adminRemove(postId, top.id);
    await expect(threads.adminRemove(postId, top.id)).rejects.toMatchObject({ code: 'conflict' });
    await expect(threads.adminRemove(postId, UNKNOWN)).rejects.toMatchObject({ code: 'not_found' });
    const other = (await h.services.feed.create(meera, postInput())).id;
    await expect(threads.adminRemove(other, child.id)).rejects.toMatchObject({ code: 'not_found' });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();

    const list = await threads.list(riya, postId, 'top');
    expect(list.map((r) => [r.id, r.deleted, r.text])).toEqual([[top.id, true, ''], [child.id, false, 'Yes, till 2 am']]);
  });
});

describe('threads privacy', () => {
  it('never looks up anonymous repliers or the anonymous OP', async () => {
    const h = await createHarness();
    const getPublicProfiles = vi.fn(h.services.accounts.getPublicProfiles);
    const threads = createThreadsService({
      repo: createMemoryThreadsRepository(),
      posts: createPostLookup(h.repos.feed),
      accounts: { getPublicProfiles },
      notifications: h.services.notifications,
      now: h.clock.now,
    });
    const [kabir, aarav, meera] = [KABIR, AARAV, MEERA].map((e) => h.seeded.find((r) => r.enrollment === e)!) as [Viewer, Viewer, Viewer];
    const postId = (await h.services.feed.create(kabir, postInput())).id;

    const op = await threads.create(kabir, postId, answer());
    const a = await threads.create(aarav, postId, answer({ replyToId: op.id }));
    await threads.setUpvote(meera, postId, a.id, true);
    await threads.list(meera, postId, 'top');
    await threads.remove(aarav, postId, a.id);
    expect(getPublicProfiles).not.toHaveBeenCalled();

    await threads.create(meera, postId, answer({ anonymous: false, replyToId: a.id }));
    await threads.list(kabir, postId, 'newest');
    const asked = getPublicProfiles.mock.calls.flatMap(([ids]) => [...ids]);
    expect(new Set(asked)).toEqual(new Set([meera.authorId]));
  });
});

describe('threads API', () => {
  let h: Harness;
  let postId: string;
  beforeEach(async () => {
    h = await createHarness();
    postId = (await h.post('/api/feed/posts', KABIR, postInput())).body.id as string;
  });
  afterEach(() => h.close());
  const base = () => `/api/feed/posts/${postId}/replies`;

  it('serves every route', async () => {
    const created = await h.post(base(), AARAV, answer());
    expect(created.status).toBe(201);
    const id = reply.parse(created.body).id;
    const child = await h.post(base(), MEERA, answer({ replyToId: id }));
    expect(child.body).toMatchObject({ parentId: id, replyingTo: { author: { kind: 'anon_label', label: 1 } } });

    const list = await h.get(base(), RIYA); // sort defaults to top
    expect(list.status).toBe(200);
    expect(list.body.map((r: Reply) => r.id)).toEqual([id, child.body.id]);
    expect((await h.get(`${base()}?sort=newest`, RIYA)).body).toHaveLength(2);

    expect((await h.put(`${base()}/${id}/upvote`, RIYA)).body).toMatchObject({ upvotes: 1, upvotedByMe: true });
    expect((await h.delete(`${base()}/${id}/upvote`, RIYA)).body).toMatchObject({ upvotes: 0, upvotedByMe: false });
    expect((await h.get(`/api/feed/posts/${postId}`, RIYA)).body.replyCount).toBe(2);

    expect((await h.delete(`${base()}/${id}`, RIYA)).status).toBe(403);
    expect((await h.delete(`${base()}/${id}`, AARAV)).status).toBe(204);
    expect((await h.get(base(), RIYA)).body[0]).toMatchObject({ id, deleted: true, text: '' });
    const deletedUpvote = await h.put(`${base()}/${id}/upvote`, RIYA);
    expect(deletedUpvote.status).toBe(404);
    expect(deletedUpvote.body.error.message).toBe('This reply was deleted.');
  });

  it('validates input and needs a signed-in user', async () => {
    expect((await h.get(base())).status).toBe(401);
    expect((await h.post(base(), undefined, answer())).status).toBe(401);
    expect((await h.get(`${base()}?sort=hot`, KABIR)).status).toBe(400);
    expect((await h.get('/api/feed/posts/nope/replies', KABIR)).status).toBe(400);
    expect((await h.get(`/api/feed/posts/${UNKNOWN}/replies`, KABIR)).status).toBe(404);
    expect((await h.post(base(), KABIR, answer({ text: ' ' }))).status).toBe(400);
    expect((await h.post(base(), KABIR, answer({ text: 'x'.repeat(501) }))).status).toBe(400);
    expect((await h.post(base(), KABIR, answer({ replyToId: UNKNOWN }))).status).toBe(400);
    expect((await h.delete(`${base()}/nope`, KABIR)).status).toBe(400);
    expect((await h.delete(`${base()}/${UNKNOWN}`, KABIR)).status).toBe(404);
    expect((await h.put(`${base()}/${UNKNOWN}/upvote`, KABIR)).status).toBe(404);
  });

  it('limits replies to 60 an hour per account', async () => {
    const key = `rl:feed-reply:acct:${h.seeded.find((r) => r.enrollment === AARAV)!.accountId}`;
    expect((await h.post(base(), AARAV, answer())).status).toBe(201);
    const direct = new Redis(testEnv.redisUrl);
    try {
      expect(await direct.get(key)).toBe('1');
      await direct.set(key, String(FEED_LIMITS.repliesPerHour - 1), 'KEEPTTL');
      expect((await h.post(base(), AARAV, answer())).status).toBe(201);
      const over = await h.post(base(), AARAV, answer());
      expect(over.status).toBe(429);
      expect(over.body.error.message).toBe('Slow down a bit, try again in 60 minutes.');
      expect((await h.post(base(), MEERA, answer())).status).toBe(201);
    } finally {
      await direct.quit();
    }
  });

  it('reply upvotes share the post upvote budget', async () => {
    const id = (await h.post(base(), MEERA, answer())).body.id as string;
    const key = `rl:feed-upvote:acct:${h.seeded.find((r) => r.enrollment === AARAV)!.accountId}`;
    await h.put(`/api/feed/posts/${postId}/upvote`, AARAV);
    await h.put(`${base()}/${id}/upvote`, AARAV);
    await h.delete(`${base()}/${id}/upvote`, AARAV);
    const direct = new Redis(testEnv.redisUrl);
    try {
      expect(await direct.get(key)).toBe('3');
      await direct.set(key, String(FEED_LIMITS.upvotesPerHour), 'KEEPTTL');
      expect((await h.put(`${base()}/${id}/upvote`, AARAV)).status).toBe(429);
      expect((await h.put(`/api/feed/posts/${postId}/upvote`, AARAV)).status).toBe(429);
    } finally {
      await direct.quit();
    }
  });
});
