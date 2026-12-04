import { notification, NOTIFICATIONS_MAX, type CreatePostInput, type CreateReplyInput, type Notification } from '@circle/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../log';
import { AARAV, createHarness, KABIR, MEERA, RIYA, type Harness } from '../../testing/harness';
import type { Viewer } from '../auth';
import { createPostLookup } from '../feed';
import { createReplyLookup, createThreadsService } from '../threads';
import { createMemoryNotificationsRepository } from './memoryRepository';
import { createNotificationsService } from './service';
import { bodyOf, campusWhen } from './text';

const DAY_MS = 24 * 60 * 60 * 1000;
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

describe('notifications service', () => {
  let h: Harness;
  let kabir: Viewer, aarav: Viewer, meera: Viewer, riya: Viewer;
  let postId: string;
  beforeEach(async () => {
    h = await createHarness();
    [kabir, aarav, meera, riya] = [KABIR, AARAV, MEERA, RIYA].map((e) => h.seeded.find((r) => r.enrollment === e)!) as [
      Viewer,
      Viewer,
      Viewer,
      Viewer,
    ];
    postId = (await h.services.feed.create(kabir, postInput())).id;
  });
  afterEach(() => h.close());
  const bell = (viewer: Viewer) => h.services.notifications.list(viewer);
  /** Replies, then moves the clock on a second, so later notifications are newer. */
  const say = async (viewer: Viewer, i: Partial<CreateReplyInput> = {}, onPost = postId) => {
    const r = await h.services.threads.create(viewer, onPost, answer(i));
    h.clock.advance(1000);
    return r;
  };

  it('a reply to my post notifies me; my own replies notify nobody about me', async () => {
    const at = h.clock.now().toISOString();
    await say(aarav);
    await say(kabir);
    expect(await bell(kabir)).toEqual([
      {
        id: expect.any(String),
        kind: 'reply_to_post',
        title: 'New reply on your post',
        body: 'Is the library open on Sunday?',
        href: `/post/${postId}`,
        createdAt: at,
        read: false,
      },
    ]);
    expect(await bell(aarav)).toEqual([]);
  });

  it('a reply to my reply notifies me only (one per reply, not the post author too)', async () => {
    const a = await say(aarav);
    await say(meera, { replyToId: a.id });
    await say(aarav, { replyToId: a.id }); // answering myself: nothing
    const k = await say(kabir, { replyToId: a.id }); // the OP answers Aarav
    await say(riya, { replyToId: k.id }); // answering the OP's reply
    expect((await bell(aarav)).map((n) => [n.kind, n.title])).toEqual([
      ['reply_to_reply', 'New reply to your reply'],
      ['reply_to_reply', 'New reply to your reply'],
    ]);
    expect((await bell(kabir)).map((n) => n.kind)).toEqual(['reply_to_reply', 'reply_to_post']);
    expect(await bell(meera)).toEqual([]);
    expect(await bell(riya)).toEqual([]);
  });

  it('newest first; the body is the start of my post; never who replied', async () => {
    const long = 'L'.repeat(79) + 'é and more words that will be cut';
    const other = (await h.services.feed.create(kabir, postInput({ text: long }))).id;
    await say(aarav, { anonymous: false, text: 'Named reply text' });
    await say(meera, { text: 'Secret reply text' }, other);
    const list = (await bell(kabir)).map((n) => notification.parse(n));
    expect(list.map((n) => n.href)).toEqual([`/post/${other}`, `/post/${postId}`]);
    expect(list[0]!.body).toBe(`${'L'.repeat(79)}é…`);
    const text = JSON.stringify(list);
    for (const leak of [AARAV, 'Named reply', 'Secret reply', 'Anon', aarav.authorId, meera.authorId, kabir.authorId]) {
      expect(text).not.toContain(leak);
    }
    expect(Object.keys(list[0]!).sort()).toEqual(['body', 'createdAt', 'href', 'id', 'kind', 'read', 'title']);
  });

  it('leaves out notifications about a removed post', async () => {
    await say(aarav);
    await h.services.feed.remove(kabir, postId);
    expect(await bell(kabir)).toEqual([]);
  });

  it('my poll ending: created once when I list, at ends_at, only for me', async () => {
    const poll = await h.services.feed.create(kabir, postInput({ text: 'Best mess day?', pollOptions: ['Mon', 'Sun'] }));
    await h.services.feed.vote(aarav, poll.id, poll.poll!.options[0]!.id);
    expect(await bell(kabir)).toEqual([]);
    h.clock.advance(DAY_MS);
    const ended = await bell(kabir);
    expect(ended).toEqual([
      expect.objectContaining({ kind: 'poll_ended', title: 'Your poll ended', href: `/post/${poll.id}`, createdAt: poll.poll!.endsAt }),
    ]);
    expect(await bell(kabir)).toEqual(ended);
    expect(await bell(aarav)).toEqual([]);
    // A removed poll post rings nothing.
    const gone = await h.services.feed.create(meera, postInput({ pollOptions: ['a', 'b'] }));
    await h.services.feed.remove(meera, gone.id);
    h.clock.advance(DAY_MS);
    expect(await bell(meera)).toEqual([]);
  });

  it('marks all of mine read (unread → read); later ones are unread', async () => {
    await say(aarav);
    const a = await say(aarav);
    await say(meera, { replyToId: a.id });
    await h.services.notifications.markAllRead(kabir);
    expect((await bell(kabir)).map((n) => n.read)).toEqual([true, true]);
    expect((await bell(aarav)).map((n) => n.read)).toEqual([false]);
    await say(riya);
    await h.services.notifications.markAllRead(kabir); // read ones keep their read_at
    await say(riya);
    expect((await bell(kabir)).map((n) => n.read)).toEqual([false, true, true, true]);
  });

  it(`lists at most NOTIFICATIONS_MAX (${NOTIFICATIONS_MAX})`, async () => {
    for (let i = 0; i < NOTIFICATIONS_MAX + 3; i++) {
      await h.repos.notifications.insert({
        recipientAuthorId: kabir.authorId,
        kind: 'reply_to_post',
        postId,
        replyId: postId,
        conversationId: null,
        rideId: null,
        matchId: null,
        title: null,
        body: null,
        createdAt: new Date(h.clock.now().getTime() + i),
      });
    }
    const list = await bell(kabir);
    expect(list).toHaveLength(NOTIFICATIONS_MAX);
    expect(list[0]!.createdAt).toBe(new Date(h.clock.now().getTime() + NOTIFICATIONS_MAX + 2).toISOString());
  });

  it('a failed send never fails the reply, and logs no ids', async () => {
    const lines: string[] = [];
    const log = createLogger('info', { write: (l: string) => void lines.push(l) });
    const repo = createMemoryNotificationsRepository();
    repo.insert = vi.fn().mockRejectedValue(new Error(`insert failed for ${kabir.authorId}`));
    const notifications = createNotificationsService({
      repo,
      posts: createPostLookup(h.repos.feed),
      replies: createReplyLookup(h.repos.threads),
      polls: h.services.polls,
      log,
      now: h.clock.now,
    });
    const threads = createThreadsService({
      repo: h.repos.threads,
      posts: createPostLookup(h.repos.feed),
      accounts: h.services.accounts,
      notifications,
      stats: h.stats,
      now: h.clock.now,
    });
    const r = await threads.create(aarav, postId, answer());
    expect(r).toMatchObject({ isMine: true, text: 'Yes, till 2 am' });
    expect(repo.insert).toHaveBeenCalledOnce();
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ msg: 'Notification not sent', kind: 'reply_to_post', error: 'Error' });
    for (const id of [kabir.authorId, aarav.authorId, postId, r.id]) expect(lines[0]).not.toContain(id);
  });
});

describe('notifications privacy', () => {
  it('creating and listing notifications never calls accounts', async () => {
    const h = await createHarness();
    const [kabir, aarav, meera] = [KABIR, AARAV, MEERA].map((e) => h.seeded.find((r) => r.enrollment === e)!) as [Viewer, Viewer, Viewer];
    const postId = (await h.services.feed.create(kabir, postInput())).id;
    await h.services.feed.create(kabir, postInput({ pollOptions: ['a', 'b'] }));
    const accounts = h.services.accounts as unknown as Record<string, unknown>;
    const spies = Object.keys(accounts)
      .filter((k) => typeof accounts[k] === 'function')
      .map((k) => vi.spyOn(accounts as Record<string, () => unknown>, k));

    const a = await h.services.threads.create(aarav, postId, answer());
    await h.services.threads.create(meera, postId, answer({ replyToId: a.id }));
    h.clock.advance(DAY_MS);
    const list: Notification[] = await h.services.notifications.list(kabir);
    await h.services.notifications.list(aarav);
    await h.services.notifications.markAllRead(kabir);
    expect(list.map((n) => n.kind).sort()).toEqual(['poll_ended', 'reply_to_post']);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

describe('notifications API', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
  });
  afterEach(() => h.close());

  it('lists mine and marks them read', async () => {
    const postId = (await h.post('/api/feed/posts', KABIR, postInput())).body.id as string;
    await h.post(`/api/feed/posts/${postId}/replies`, AARAV, answer());
    const list = await h.get('/api/notifications', KABIR);
    expect(list.status).toBe(200);
    expect(notification.array().parse(list.body)).toEqual([expect.objectContaining({ kind: 'reply_to_post', read: false })]);
    expect((await h.get('/api/notifications', AARAV)).body).toEqual([]);
    expect((await h.post('/api/notifications/read', KABIR)).status).toBe(204);
    expect((await h.get('/api/notifications', KABIR)).body).toEqual([expect.objectContaining({ read: true })]);
  });

  it('needs a signed-in user', async () => {
    expect((await h.get('/api/notifications')).status).toBe(401);
    expect((await h.post('/api/notifications/read')).status).toBe(401);
  });
});

describe('campusWhen', () => {
  it('reads in campus time (IST), 12-hour', () => {
    expect(campusWhen(new Date('2026-11-02T10:00:00Z'))).toBe('Mon 2 Nov, 3:30 pm');
    expect(campusWhen(new Date('2026-12-31T18:45:00Z'))).toBe('Fri 1 Jan, 12:15 am');
    expect(campusWhen(new Date('2026-11-02T06:30:00Z'))).toBe('Mon 2 Nov, 12:00 pm');
  });
});

describe('bodyOf', () => {
  it('keeps up to 80 characters, else cuts with an ellipsis (whole code points)', () => {
    expect(bodyOf('short')).toBe('short');
    expect(bodyOf('x'.repeat(80))).toBe('x'.repeat(80));
    expect(bodyOf('x'.repeat(81))).toBe(`${'x'.repeat(80)}…`);
    expect(bodyOf('😀'.repeat(81))).toBe(`${'😀'.repeat(80)}…`);
  });
});
