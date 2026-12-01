import { describe, expect, it } from 'vitest';
import { FEED_LIMITS, type Reply } from '@circle/shared';
import { staffMe } from '../../test/fixtures';
import { createMockApi } from './index';

const ids = (replies: Reply[]) => replies.map((r) => r.id);
const byId = (replies: Reply[], id: string) => replies.find((r) => r.id === id)!;
const anon = { anonymous: true };

describe('mock threads: order and "replying to"', () => {
  it('sends first-level replies in sort order, each followed by its children oldest first', async () => {
    const api = createMockApi({ signedIn: true });
    expect(ids(await api.feed.replies('p5', 'top'))).toEqual(['r1', 'r1a', 'r1b', 'r2', 'r3', 'r3a', 'r3b', 'r4']);
    expect(ids(await api.feed.replies('p5', 'newest'))).toEqual(['r4', 'r3', 'r3a', 'r3b', 'r2', 'r1', 'r1a', 'r1b']);
  });

  it('says who each reply answers, as the thread sees them', async () => {
    const replies = await createMockApi({ signedIn: true }).feed.replies('p5', 'top');
    expect(byId(replies, 'r1').replyingTo).toBeNull();
    expect(byId(replies, 'r1a').replyingTo).toEqual({ author: { kind: 'anon_label', label: 1 }, isOp: false });
    expect(byId(replies, 'r1b').replyingTo).toEqual({ author: { kind: 'anonymous' }, isOp: true });
    expect(byId(replies, 'r3b')).toMatchObject({ parentId: 'r3', replyingTo: { author: { kind: 'anon_label', label: 1 }, isOp: false } });
  });

  it('keeps a reply to a child flat under the first-level reply', async () => {
    const api = createMockApi({ signedIn: true });
    const mine = await api.feed.reply('p5', { replyToId: 'r3b', text: 'Agreed.', ...anon });
    expect(mine).toMatchObject({ parentId: 'r3', replyingTo: { author: { kind: 'anon_label', label: 2 }, isOp: false }, isMine: true });
    const top = await api.feed.reply('p5', { replyToId: null, text: 'New thought.', ...anon });
    expect(top).toMatchObject({ parentId: null, replyingTo: null });
    await expect(api.feed.reply('p5', { replyToId: 'r6', text: 'Wrong thread', ...anon })).rejects.toMatchObject({ code: 'invalid' });
  });
});

describe('mock threads: labels', () => {
  it('gives me one stable Anon N per thread, never carried over', async () => {
    const api = createMockApi({ signedIn: true });
    expect((await api.feed.reply('p5', { replyToId: null, text: 'one', ...anon })).author).toEqual({ kind: 'anon_label', label: 4 });
    expect((await api.feed.reply('p5', { replyToId: 'r1', text: 'two', ...anon })).author).toEqual({ kind: 'anon_label', label: 4 });
    expect((await api.feed.reply('p2', { replyToId: null, text: 'other thread', ...anon })).author).toEqual({ kind: 'anon_label', label: 2 });
  });

  it('assigns the label on my first anonymous reply, after a named one', async () => {
    const api = createMockApi({ signedIn: true });
    const named = await api.feed.reply('p2', { replyToId: null, text: 'named', anonymous: false });
    expect(named.author).toEqual({ kind: 'enrollment', enrollment: 'E23BBAU0107' });
    expect((await api.feed.reply('p2', { replyToId: null, text: 'anon', ...anon })).author).toEqual({ kind: 'anon_label', label: 2 });
  });

  it('never marks my named reply OP on my anonymous post (that would unmask it)', async () => {
    const api = createMockApi({ signedIn: true });
    const named = await api.feed.reply('p3', { replyToId: null, text: 'Still cold today.', anonymous: false });
    expect(named).toMatchObject({ author: { kind: 'enrollment' }, isOp: false });
  });

  it('marks the post author as OP, with no Anon label', async () => {
    const api = createMockApi({ signedIn: true });
    const op = await api.feed.reply('p3', { replyToId: 'r5', text: 'Thanks, Thursday then.', ...anon });
    expect(op).toMatchObject({ author: { kind: 'anonymous' }, isOp: true, replyingTo: { author: { kind: 'anon_label', label: 1 }, isOp: false } });
  });

  it('keeps staff anonymous even when they ask otherwise', async () => {
    const api = createMockApi({ signedIn: true, me: () => staffMe });
    expect((await api.feed.reply('p5', { replyToId: null, text: 'Noted.', anonymous: false })).author).toEqual({ kind: 'anon_label', label: 4 });
  });

  it('never returns an email, and marks only my replies as mine', async () => {
    const api = createMockApi({ signedIn: true });
    await api.feed.reply('p5', { replyToId: null, text: 'mine', anonymous: false });
    const replies = await api.feed.replies('p5', 'top');
    expect(JSON.stringify(replies)).not.toMatch(/@/);
    expect(replies.filter((r) => r.isMine).map((r) => r.text)).toEqual(['mine']);
  });
});

describe('mock threads: delete, upvotes and limits', () => {
  it('lets only the author delete a reply; it shows deleted and its children stay', async () => {
    const api = createMockApi({ signedIn: true });
    await expect(api.feed.removeReply('p5', 'r1')).rejects.toMatchObject({ code: 'forbidden' });
    const mine = await api.feed.reply('p5', { replyToId: null, text: 'Oops', ...anon });
    const kid = await api.feed.reply('p5', { replyToId: mine.id, text: 'Under it', ...anon });
    expect((await api.feed.get('p5')).replyCount).toBe(10);

    await api.feed.removeReply('p5', mine.id);
    const replies = await api.feed.replies('p5', 'newest');
    expect(byId(replies, mine.id)).toMatchObject({ deleted: true, text: '' });
    expect(byId(replies, kid.id)).toMatchObject({ deleted: false, text: 'Under it', parentId: mine.id });
    expect((await api.feed.get('p5')).replyCount).toBe(9);
    // Answering a deleted reply is allowed (the app hides the button); upvoting it isn't.
    expect((await api.feed.reply('p5', { replyToId: mine.id, text: 'late', ...anon })).parentId).not.toBeNull();
    await expect(api.feed.setReplyUpvote('p5', mine.id, true)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('upvotes a reply idempotently', async () => {
    const api = createMockApi({ signedIn: true });
    expect((await api.feed.setReplyUpvote('p5', 'r2', true)).upvotes).toBe(42);
    expect((await api.feed.setReplyUpvote('p5', 'r2', true)).upvotes).toBe(42);
    expect(await api.feed.setReplyUpvote('p5', 'r2', false)).toMatchObject({ upvotes: 41, upvotedByMe: false });
  });

  it('limits replies to 60 an hour', async () => {
    let t = new Date('2026-12-01T10:00:00Z');
    const api = createMockApi({ signedIn: true, now: () => t });
    for (let i = 0; i < FEED_LIMITS.repliesPerHour; i++) await api.feed.reply('p5', { replyToId: null, text: `r${i}`, ...anon });
    await expect(api.feed.reply('p5', { replyToId: null, text: 'more', ...anon })).rejects.toMatchObject({
      code: 'rate_limited', message: 'Slow down a bit, try again in 60 minutes.',
    });
    t = new Date('2026-12-01T11:00:00Z');
    await expect(api.feed.reply('p5', { replyToId: null, text: 'later', ...anon })).resolves.toBeDefined();
  });

  it('counts reply upvotes in the same budget as post upvotes', async () => {
    const api = createMockApi({ signedIn: true, now: () => new Date('2026-12-01T10:00:00Z') });
    for (let i = 0; i < FEED_LIMITS.upvotesPerHour - 1; i++) await api.feed.setUpvote('p5', i % 2 === 0);
    await api.feed.setReplyUpvote('p5', 'r1', true);
    await expect(api.feed.setReplyUpvote('p5', 'r1', false)).rejects.toMatchObject({ code: 'rate_limited' });
    await expect(api.feed.setUpvote('p5', false)).rejects.toMatchObject({ code: 'rate_limited' });
  });
});
