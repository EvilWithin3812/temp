import { describe, expect, it } from 'vitest';
import { createMockApi } from './index';

describe('mock feed order and paging', () => {
  const ids = (page: { posts: { id: string }[] }) => page.posts.map((p) => p.id);

  it('Hot ranks upvotes against age; New is newest first', async () => {
    const api = createMockApi({ signedIn: true });
    expect(ids(await api.feed.list({ sort: 'hot', flair: 'all' }))).toEqual(['p2', 'p1', 'p5', 'p3', 'p4']);
    expect(ids(await api.feed.list({ sort: 'new', flair: 'all' }))).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
  });

  it.each(['hot', 'new'] as const)('pages 20 at a time without repeats (%s)', async (sort) => {
    const api = createMockApi({ signedIn: true });
    for (let i = 0; i < 25; i++) await api.feed.create({ flair: 'meme', text: `post ${i}`, anonymous: true });
    const first = await api.feed.list({ sort, flair: 'all' });
    expect(first.posts).toHaveLength(20);
    expect(first.nextCursor).not.toBeNull();
    const second = await api.feed.list({ sort, flair: 'all' }, first.nextCursor!);
    expect(second.posts).toHaveLength(10);
    expect(second.nextCursor).toBeNull();
    expect(new Set([...ids(first), ...ids(second)]).size).toBe(30);
  });
});

describe('mock API privacy', () => {
  it('never returns an email in feed content', async () => {
    const api = createMockApi({ signedIn: true });
    const { posts } = await api.feed.list({ sort: 'new', flair: 'all' });
    expect(JSON.stringify(posts)).not.toMatch(/@bennett\.edu\.in/);
    const replies = await api.feed.replies('p5', 'top');
    expect(JSON.stringify(replies)).not.toMatch(/@/);
  });

  it('labels anonymous repliers per thread and marks the OP', async () => {
    const api = createMockApi({ signedIn: true });
    const replies = await api.feed.replies('p5', 'newest');
    const op = replies.find((r) => r.isOp);
    expect(op?.author).toEqual({ kind: 'anonymous' });
    const labels = replies.flatMap((r) => (r.author.kind === 'anon_label' ? [r.author.label] : []));
    expect(Math.min(...labels)).toBe(1);
  });

  it('shows poll totals only after voting, once', async () => {
    const api = createMockApi({ signedIn: true });
    const before = await api.feed.get('p1');
    expect(before.poll?.status).toBe('not_voted');
    expect(before.poll?.options[0]).not.toHaveProperty('votes');
    const after = await api.feed.vote('p1', 'o2');
    expect(after.poll?.status).toBe('voted');
    await expect(api.feed.vote('p1', 'o1')).rejects.toThrow('already voted');
  });

  it('lists sell items under the enrollment number, never anonymously', async () => {
    const api = createMockApi({ signedIn: true });
    const listing = await api.market.create({ title: 'Lamp', pricePaise: 10000, category: 'Hostel', condition: 'Good', photoLabels: [] });
    expect(listing.seller).toBe('E23BBAU0107');
  });

  it('rejects personal Microsoft accounts', async () => {
    const api = createMockApi();
    if (api.auth.microsoft.kind !== 'simulated') throw new Error('mock sign-in is simulated');
    expect(await api.auth.microsoft.pick('kabir.m@outlook.com')).toEqual({ ok: false, reason: 'personal_account' });
    expect(await api.auth.getPendingDetails()).toBeNull();
  });

  it('keeps a university account pending until its details are confirmed', async () => {
    const api = createMockApi();
    if (api.auth.microsoft.kind !== 'simulated') throw new Error('mock sign-in is simulated');
    await api.auth.microsoft.pick('e23bbau0107@bennett.edu.in');
    expect(await api.auth.getPendingDetails()).toMatchObject({ kind: 'student', enrollment: 'E23BBAU0107' });
    expect(await api.auth.getMe()).toBeNull();
    const me = await api.auth.confirmDetails({ fullName: 'Kabir Malhotra' });
    expect(me.kind).toBe('student');
    expect(await api.auth.getPendingDetails()).toBeNull();
  });

  it('signs out everywhere', async () => {
    const api = createMockApi({ signedIn: true });
    await api.auth.signOutEverywhere();
    expect(await api.auth.getMe()).toBeNull();
  });

});
