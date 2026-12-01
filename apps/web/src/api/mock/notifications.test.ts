import { describe, expect, it } from 'vitest';
import type { Notification } from '@circle/shared';
import type { ReplyRow } from './seed';
import { fillerPosts } from '../../test/fixtures';
import { createMockApi } from './index';

const DAY_MS = 24 * 60 * 60 * 1000;
const anon = { anonymous: true };
const P3_TEXT = "Is anyone else's geyser in B-block cold since Monday? Raised a ticket twice already.";
const brief = (list: Notification[]) => list.map(({ kind, href }) => ({ kind, href }));

/** Someone else (Aarav, by name) answers in a thread, seeded so the mock's one signed-in person isn't the author. */
const aaravReplies = (...answers: Array<{ id: string; postId: string; replyToId: string | null; parentId: string | null }>) =>
  (seeded: ReplyRow[]): ReplyRow[] => [
    ...seeded,
    ...answers.map((a, i): ReplyRow => ({
      ...a, authorId: 'a_451', anonymous: false, status: 'published', text: 'Aarav says hi',
      createdAt: new Date(Date.now() - (5 - i) * 60_000).toISOString(), upvotes: 0, upvotedByMe: false,
    })),
  ];

describe('mock notifications', () => {
  it('seeds a reply to my post and a reply to my reply, newest first, quoting my post', async () => {
    const list = await createMockApi({ signedIn: true }).notifications.list();
    expect(brief(list)).toEqual([{ kind: 'reply_to_reply', href: '/post/p3' }, { kind: 'reply_to_post', href: '/post/p3' }]);
    expect(list.map((n) => n.title)).toEqual(['New reply to your reply', 'New reply on your post']);
    expect(list[0]!.body).toBe(`${P3_TEXT.slice(0, 80)}…`);
    expect(list.every((n) => !n.read)).toBe(true);
    expect(list[0]!.createdAt > list[1]!.createdAt).toBe(true);
  });

  it('a first-level reply goes to the post author, a reply to a reply only to its author (one per reply)', async () => {
    const api = createMockApi({
      signedIn: true,
      // On my p3: to my post (x1), to Meera's r5 (x2, not mine: nothing), to my r5a (x3, one item, not two).
      replies: aaravReplies(
        { id: 'x1', postId: 'p3', replyToId: null, parentId: null },
        { id: 'x2', postId: 'p3', replyToId: 'r5', parentId: 'r5' },
        { id: 'x3', postId: 'p3', replyToId: 'r5a', parentId: 'r5' },
      ),
    });
    expect((await api.notifications.list()).map((n) => n.kind)).toEqual(['reply_to_reply', 'reply_to_post', 'reply_to_reply', 'reply_to_post']);
  });

  it('never says who replied', async () => {
    const api = createMockApi({ signedIn: true, replies: aaravReplies({ id: 'x1', postId: 'p3', replyToId: null, parentId: null }) });
    const text = JSON.stringify(await api.notifications.list());
    expect(text).not.toMatch(/E22CSEU0451|Aarav|a_451|Anon|@/);
    expect(text).not.toContain('Aarav says hi');
  });

  it('never notifies me about my own replies, and my replies to others are not in my bell', async () => {
    const api = createMockApi({ signedIn: true });
    const before = await api.notifications.list();
    const mine = await api.feed.reply('p3', { replyToId: null, text: 'Still cold.', ...anon });
    await api.feed.reply('p3', { replyToId: mine.id, text: 'Talking to myself.', ...anon });
    await api.feed.reply('p5', { replyToId: 'r1', text: 'Agreed.', ...anon }); // goes to Dev, not me
    await api.feed.reply('p2', { replyToId: null, text: 'Me too.', ...anon }); // goes to Aarav, not me
    expect(await api.notifications.list()).toEqual(before);
  });

  it('creates "Your poll ended" once, lazily, when my list is read after endsAt', async () => {
    let t = new Date('2026-12-01T10:00:00Z');
    const api = createMockApi({ signedIn: true, now: () => t });
    const poll = await api.feed.create({ flair: 'food', text: 'Kathi or canteen?', anonymous: true, pollOptions: ['Kathi', 'Canteen'] });
    expect((await api.notifications.list()).filter((n) => n.kind === 'poll_ended')).toEqual([]);

    t = new Date('2026-12-02T10:00:00Z'); // endsAt: 1 day
    const ended = (await api.notifications.list()).filter((n) => n.kind === 'poll_ended');
    expect(ended).toEqual([expect.objectContaining({
      title: 'Your poll ended', body: 'Kathi or canteen?', href: `/post/${poll.id}`, read: false,
      createdAt: '2026-12-02T10:00:00.000Z',
    })]);
    t = new Date(t.getTime() + DAY_MS);
    expect((await api.notifications.list()).filter((n) => n.kind === 'poll_ended')).toHaveLength(1);
  });

  it("leaves out removed posts' items", async () => {
    const api = createMockApi({ signedIn: true });
    await api.feed.remove('p3');
    expect(await api.notifications.list()).toEqual([]);
  });

  it('marks all of mine read', async () => {
    const api = createMockApi({ signedIn: true });
    await api.notifications.markAllRead();
    expect((await api.notifications.list()).map((n) => n.read)).toEqual([true, true]);
  });
});

describe('mock new posts count', () => {
  it("counts nothing right after a page is read, even with newer posts on Hot's later pages", async () => {
    const api = createMockApi({ signedIn: true, posts: fillerPosts(25) });
    const page = await api.feed.list({ sort: 'hot', flair: 'all' });
    expect(page.nextCursor).not.toBeNull();
    expect(await api.feed.newCount({ flair: 'all' }, page.asOf)).toBe(0);
  });

  it('counts published posts newer than since, with the flair filter', async () => {
    let t = new Date('2030-01-01T10:00:00Z');
    const api = createMockApi({ signedIn: true, now: () => t });
    const since = t.toISOString();
    expect(await api.feed.newCount({ flair: 'all' }, since)).toBe(0);

    t = new Date('2030-01-01T10:01:00Z');
    await api.feed.create({ flair: 'meme', text: 'One', anonymous: true });
    const gone = await api.feed.create({ flair: 'food', text: 'Two', anonymous: true });
    expect(await api.feed.newCount({ flair: 'all' }, since)).toBe(2);
    expect(await api.feed.newCount({ flair: 'meme' }, since)).toBe(1);
    expect(await api.feed.newCount({ flair: 'all' }, t.toISOString())).toBe(0); // strictly newer

    await api.feed.remove(gone.id);
    expect(await api.feed.newCount({ flair: 'all' }, since)).toBe(1);
  });
});
