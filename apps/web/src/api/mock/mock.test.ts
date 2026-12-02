import { describe, expect, it } from 'vitest';
import { FEED_LIMITS, PHOTO_MAX_BYTES, PHOTOS_PER_DAY, VIDEOS_PER_DAY } from '@circle/shared';
import { fillerPosts, staffMe } from '../../test/fixtures';
import { createMockApi } from './index';

describe('mock feed order and paging', () => {
  const ids = (page: { posts: { id: string }[] }) => page.posts.map((p) => p.id);

  it('Hot ranks upvotes against age; New is newest first', async () => {
    const api = createMockApi({ signedIn: true });
    expect(ids(await api.feed.list({ sort: 'hot', flair: 'all' }))).toEqual(['p2', 'p1', 'p5', 'p3', 'p4']);
    expect(ids(await api.feed.list({ sort: 'new', flair: 'all' }))).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
  });

  it.each(['hot', 'new'] as const)('pages 20 at a time without repeats (%s)', async (sort) => {
    const api = createMockApi({ signedIn: true, posts: fillerPosts(25) });
    const first = await api.feed.list({ sort, flair: 'all' });
    expect(first.posts).toHaveLength(20);
    expect(first.nextCursor).not.toBeNull();
    const second = await api.feed.list({ sort, flair: 'all' }, first.nextCursor!);
    expect(second.posts).toHaveLength(10);
    expect(second.nextCursor).toBeNull();
    expect(new Set([...ids(first), ...ids(second)]).size).toBe(30);
  });
});

describe('mock feed posts', () => {
  const ids = (posts: { id: string }[]) => posts.map((p) => p.id);

  it('saves and unsaves idempotently; Saved is most recently saved first', async () => {
    const api = createMockApi({ signedIn: true });
    expect(await api.feed.saved()).toEqual([]);
    expect((await api.feed.setSaved('p2', true)).savedByMe).toBe(true);
    await api.feed.setSaved('p5', true);
    await api.feed.setSaved('p2', true);
    expect(ids(await api.feed.saved())).toEqual(['p5', 'p2']);
    expect((await api.feed.get('p5')).savedByMe).toBe(true);
    expect((await api.feed.setSaved('p5', false)).savedByMe).toBe(false);
    await api.feed.setSaved('p5', false);
    expect(ids(await api.feed.saved())).toEqual(['p2']);
  });

  it('lists my posts newest first', async () => {
    const api = createMockApi({ signedIn: true });
    expect(ids(await api.feed.mine())).toEqual(['p3']);
    const fresh = await api.feed.create({ flair: 'rant', text: 'Mine', anonymous: true });
    expect(fresh.isMine).toBe(true);
    expect(ids(await api.feed.mine())).toEqual([fresh.id, 'p3']);
  });

  it('lets only the author delete a post, which is then gone everywhere', async () => {
    const api = createMockApi({ signedIn: true });
    await expect(api.feed.remove('p2')).rejects.toMatchObject({ code: 'forbidden' });
    await api.feed.setSaved('p3', true);
    await api.feed.remove('p3');
    expect(ids((await api.feed.list({ sort: 'new', flair: 'all' })).posts)).not.toContain('p3');
    await expect(api.feed.get('p3')).rejects.toMatchObject({ code: 'not_found' });
    expect(await api.feed.saved()).toEqual([]);
    expect(await api.feed.mine()).toEqual([]);
    await expect(api.feed.setUpvote('p3', true)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('posts staff anonymously even when they ask otherwise', async () => {
    const api = createMockApi({ signedIn: true, me: () => staffMe });
    const post = await api.feed.create({ flair: 'event', text: 'Library open late', anonymous: false });
    expect(post.author).toEqual({ kind: 'anonymous' });
  });

  it('limits posts to 5 an hour per account', async () => {
    let t = new Date('2026-12-01T10:00:00Z');
    const api = createMockApi({ signedIn: true, now: () => t });
    for (let i = 0; i < FEED_LIMITS.postsPerHour; i++) await api.feed.create({ flair: 'meme', text: `post ${i}`, anonymous: true });
    await expect(api.feed.create({ flair: 'meme', text: 'one more', anonymous: true })).rejects.toMatchObject({
      code: 'rate_limited', message: 'Slow down a bit, try again in 60 minutes.',
    });
    t = new Date('2026-12-01T11:00:00Z');
    await expect(api.feed.create({ flair: 'meme', text: 'an hour later', anonymous: true })).resolves.toBeDefined();
  });

  it('upvotes idempotently, and limits upvote calls to 300 an hour', async () => {
    const api = createMockApi({ signedIn: true, now: () => new Date('2026-12-01T10:00:00Z') });
    expect((await api.feed.setUpvote('p5', true)).upvotes).toBe(213);
    expect((await api.feed.setUpvote('p5', true)).upvotes).toBe(213);
    expect((await api.feed.setUpvote('p5', false)).upvotes).toBe(212);
    expect((await api.feed.setUpvote('p5', false)).upvotedByMe).toBe(false);
    for (let i = 4; i < FEED_LIMITS.upvotesPerHour; i++) await api.feed.setUpvote('p5', i % 2 === 0);
    await expect(api.feed.setUpvote('p5', true)).rejects.toMatchObject({ code: 'rate_limited' });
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

  it('shows every anonymous replier as just Anonymous and marks the OP', async () => {
    const api = createMockApi({ signedIn: true });
    const replies = await api.feed.replies('p5', 'newest');
    const op = replies.find((r) => r.isOp);
    expect(op?.author).toEqual({ kind: 'anonymous' });
    const anonymous = replies.filter((r) => r.author.kind !== 'enrollment');
    expect(anonymous.length).toBeGreaterThan(2);
    for (const r of anonymous) expect(r.author).toStrictEqual({ kind: 'anonymous' });
    expect(JSON.stringify(replies)).not.toMatch(/"label"/);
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

  it('attaches uploaded photos once each, to posts or listings as they were uploaded for', async () => {
    const api = createMockApi({ signedIn: true });
    const jpeg = () => new Blob(['jpeg'], { type: 'image/jpeg' });
    const progress: number[] = [];
    const a = await api.media.upload(jpeg(), 'post', (f) => progress.push(f));
    const b = await api.media.upload(jpeg(), 'post');
    expect(progress).toEqual([1]);
    const post = await api.feed.create({ flair: 'meme', text: 'two photos', anonymous: true, photoIds: [b.mediaId, a.mediaId] });
    expect(post.media).toEqual({ kind: 'photos', photos: [{ url: b.url, alt: 'Photo 1 of 2' }, { url: a.url, alt: 'Photo 2 of 2' }] });
    // Used already.
    await expect(api.feed.create({ flair: 'meme', text: 'again', anonymous: true, photoIds: [a.mediaId] })).rejects.toMatchObject({ code: 'invalid' });

    const forListing = await api.media.upload(jpeg(), 'listing');
    await expect(api.feed.create({ flair: 'meme', text: 'wrong purpose', anonymous: true, photoIds: [forListing.mediaId] })).rejects.toMatchObject({ code: 'invalid' });
    const listing = await api.market.create({ title: 'Lamp', pricePaise: 10000, category: 'Hostel', condition: 'Good', photoLabels: ['Lamp'], photoIds: [forListing.mediaId] });
    expect(listing.photoUrls).toEqual([forListing.url]);
    expect(listing).not.toHaveProperty('photoIds');
    expect((await api.market.list())[0]!.photoUrls).toEqual([forListing.url]);
  });

  it('attaches a Lost & Found photo with the item, all or nothing, only if uploaded for `lost`', async () => {
    const api = createMockApi({ signedIn: true });
    const jpeg = () => new Blob(['jpeg'], { type: 'image/jpeg' });
    const base = { kind: 'found', what: 'Ring', where: 'Gym', when: new Date().toISOString(), anonymous: true } as const;
    const before = (await api.lostFound.list()).length;

    const forListing = await api.media.upload(jpeg(), 'listing');
    await expect(api.lostFound.create({ ...base, photoIds: [forListing.mediaId] })).rejects.toMatchObject({ code: 'invalid' });
    expect(await api.lostFound.list()).toHaveLength(before); // nothing posted

    const photo = await api.media.upload(jpeg(), 'lost');
    const item = await api.lostFound.create({ ...base, photoIds: [photo.mediaId] });
    expect(item.photoUrls).toEqual([photo.url]);
    expect(item).not.toHaveProperty('photoIds');
    expect((await api.lostFound.get(item.id)).photoUrls).toEqual([photo.url]);
    // Used already.
    await expect(api.lostFound.create({ ...base, photoIds: [photo.mediaId] })).rejects.toMatchObject({ code: 'invalid' });

    expect((await api.lostFound.create(base)).photoUrls).toEqual([]);
  });

  it('limits photo size and photos per day', async () => {
    const api = createMockApi({ signedIn: true });
    await expect(api.media.upload(new Blob([new Uint8Array(PHOTO_MAX_BYTES + 1)]), 'post')).rejects.toMatchObject({ code: 'invalid' });
    for (let i = 0; i < PHOTOS_PER_DAY; i++) await api.media.upload(new Blob(['x']), 'post');
    await expect(api.media.upload(new Blob(['x']), 'post')).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it('posts a video with its cover, never together with photos or a poll', async () => {
    const api = createMockApi({ signedIn: true, videoDurationSec: 42 });
    const mp4 = () => new Blob(['mp4'], { type: 'video/mp4' });
    const jpeg = () => new Blob(['jpeg'], { type: 'image/jpeg' });
    const video = await api.media.upload(mp4(), 'post');
    const cover = await api.media.upload(jpeg(), 'post');
    expect(video).toMatchObject({ kind: 'video', durationSec: 42 });
    expect(cover.kind).toBe('photo');

    const base = { flair: 'meme', text: 'clip', anonymous: true } as const;
    const photo = await api.media.upload(jpeg(), 'post');
    await expect(api.feed.create({ ...base, video: { mediaId: video.mediaId, posterId: cover.mediaId }, photoIds: [photo.mediaId] }))
      .rejects.toMatchObject({ code: 'invalid' });
    await expect(api.feed.create({ ...base, video: { mediaId: video.mediaId, posterId: cover.mediaId }, pollOptions: ['a', 'b'] }))
      .rejects.toMatchObject({ code: 'invalid' });
    // The video can't be its own cover, nor a photo the video.
    await expect(api.feed.create({ ...base, video: { mediaId: cover.mediaId, posterId: video.mediaId } })).rejects.toMatchObject({ code: 'invalid' });

    const post = await api.feed.create({ ...base, video: { mediaId: video.mediaId, posterId: cover.mediaId } });
    expect(post.media).toEqual({ kind: 'video', url: video.url, posterUrl: cover.url, durationSec: 42, alt: 'Video' });
    // Used already.
    await expect(api.feed.create({ ...base, video: { mediaId: video.mediaId, posterId: cover.mediaId } })).rejects.toMatchObject({ code: 'invalid' });
    // Videos go with posts only.
    await expect(api.media.upload(mp4(), 'listing')).rejects.toMatchObject({ code: 'invalid' });
  });

  it(`limits videos to ${VIDEOS_PER_DAY} a day, apart from photos`, async () => {
    const api = createMockApi({ signedIn: true });
    for (let i = 0; i < VIDEOS_PER_DAY; i++) await api.media.upload(new Blob(['v'], { type: 'video/mp4' }), 'post');
    await expect(api.media.upload(new Blob(['v'], { type: 'video/mp4' }), 'post')).rejects.toMatchObject({ code: 'rate_limited' });
    expect((await api.media.upload(new Blob(['x'], { type: 'image/jpeg' }), 'post')).kind).toBe('photo');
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
