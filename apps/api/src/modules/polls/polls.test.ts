import { post, type CreatePostInput } from '@circle/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AARAV, createHarness, KABIR, MEERA, RIYA, type Harness } from '../../testing/harness';
import type { Viewer } from '../auth';

const UNKNOWN = '00000000-0000-4000-8000-000000000000';
const DAY_MS = 24 * 60 * 60 * 1000;
const pollPost = (overrides: Partial<CreatePostInput> = {}): CreatePostInput => ({
  flair: 'question',
  text: 'Best mess day?',
  anonymous: true,
  pollOptions: ['Monday', 'Friday', 'Sunday'],
  ...overrides,
});

describe('polls (through the feed)', () => {
  let h: Harness;
  let kabir: Viewer, aarav: Viewer, meera: Viewer, riya: Viewer;
  beforeEach(async () => {
    h = await createHarness();
    [kabir, aarav, meera, riya] = [KABIR, AARAV, MEERA, RIYA].map((e) => h.seeded.find((r) => r.enrollment === e)!) as [
      Viewer,
      Viewer,
      Viewer,
      Viewer,
    ];
  });
  afterEach(() => h.close());
  const feed = () => h.services.feed;

  it('creates a post with its poll, open 1 day by default or 1, 3 or 7 days', async () => {
    const p = post.parse(await feed().create(kabir, pollPost()));
    const day = new Date(h.clock.now().getTime() + DAY_MS).toISOString();
    expect(p.poll).toEqual({
      status: 'not_voted',
      options: [
        { id: expect.any(String), label: 'Monday' },
        { id: expect.any(String), label: 'Friday' },
        { id: expect.any(String), label: 'Sunday' },
      ],
      totalVotes: 0,
      endsAt: day,
    });
    const week = await feed().create(kabir, pollPost({ pollDays: 7 }));
    expect(week.poll?.endsAt).toBe(new Date(h.clock.now().getTime() + 7 * DAY_MS).toISOString());
    // Posts without a poll carry none.
    expect(await feed().create(kabir, { flair: 'rant', text: 'no poll', anonymous: true })).not.toHaveProperty('poll');
  });

  it('one final vote; counts only after voting', async () => {
    const p = await feed().create(kabir, pollPost());
    const [monday, friday] = p.poll!.options.map((o) => o.id);
    const voted = await feed().vote(aarav, p.id, friday!);
    expect(voted.poll).toEqual({
      status: 'voted',
      options: [
        { id: monday, label: 'Monday', votes: 0 },
        { id: friday, label: 'Friday', votes: 1 },
        { id: expect.any(String), label: 'Sunday', votes: 0 },
      ],
      myOptionId: friday,
      totalVotes: 1,
      endsAt: p.poll!.endsAt,
    });
    await expect(feed().vote(aarav, p.id, monday!)).rejects.toMatchObject({ code: 'conflict', message: 'You already voted.' });
    await feed().vote(meera, p.id, monday!);

    // Not voted yet: the total only, no per-option counts.
    const unseen = (await feed().get(riya, p.id)).poll!;
    expect(unseen).toEqual({ status: 'not_voted', options: unseen.options, totalVotes: 2, endsAt: p.poll!.endsAt });
    expect(JSON.stringify(unseen)).not.toContain('votes"');
    expect((await feed().list(aarav, { sort: 'new' })).posts[0]?.poll).toMatchObject({ status: 'voted', totalVotes: 2 });
  });

  it('closes for everyone at ends_at, with results; no votes after', async () => {
    const p = await feed().create(kabir, pollPost({ pollDays: 3 }));
    const friday = p.poll!.options[1]!.id;
    await feed().vote(aarav, p.id, friday);
    h.clock.advance(3 * DAY_MS);
    expect((await feed().get(riya, p.id)).poll).toMatchObject({
      status: 'closed',
      myOptionId: null,
      totalVotes: 1,
      options: [{ votes: 0 }, { votes: 1 }, { votes: 0 }],
    });
    expect((await feed().get(aarav, p.id)).poll).toMatchObject({ status: 'closed', myOptionId: friday });
    await expect(feed().vote(riya, p.id, friday)).rejects.toMatchObject({ code: 'conflict', message: 'This poll has closed.' });
  });

  it('refuses unknown options, posts without a poll and removed posts', async () => {
    const p = await feed().create(kabir, pollPost());
    const plain = await feed().create(kabir, { flair: 'rant', text: 'no poll', anonymous: true });
    await expect(feed().vote(aarav, p.id, UNKNOWN)).rejects.toMatchObject({ code: 'invalid' });
    await expect(feed().vote(aarav, p.id, 'nope')).rejects.toMatchObject({ code: 'invalid' });
    await expect(feed().vote(aarav, plain.id, UNKNOWN)).rejects.toMatchObject({ code: 'invalid', message: 'This post has no poll.' });
    await expect(feed().vote(aarav, UNKNOWN, UNKNOWN)).rejects.toMatchObject({ code: 'not_found' });
    await feed().remove(kabir, p.id);
    await expect(feed().vote(aarav, p.id, p.poll!.options[0]!.id)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('tells which polls have ended, with their ends_at (for the bell)', async () => {
    const day = await feed().create(kabir, pollPost());
    const week = await feed().create(kabir, pollPost({ pollDays: 7 }));
    const plain = await feed().create(kabir, { flair: 'rant', text: 'no poll', anonymous: true });
    const ids = [day.id, week.id, plain.id, UNKNOWN];
    expect(await h.services.polls.endedAmong(ids)).toEqual(new Map());
    expect(await h.services.polls.endedAmong([])).toEqual(new Map());
    h.clock.advance(DAY_MS);
    expect(await h.services.polls.endedAmong(ids)).toEqual(new Map([[day.id, new Date(day.poll!.endsAt)]]));
  });
});

describe('polls API', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
  });
  afterEach(() => h.close());

  it('votes and validates', async () => {
    const created = await h.post('/api/feed/posts', KABIR, pollPost({ pollDays: 3 }));
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    const optionId = created.body.poll.options[0].id as string;
    expect((await h.post(`/api/feed/posts/${id}/vote`, AARAV, {})).status).toBe(400);
    const voted = await h.post(`/api/feed/posts/${id}/vote`, AARAV, { optionId });
    expect(voted.status).toBe(200);
    expect(post.parse(voted.body).poll).toMatchObject({ status: 'voted', myOptionId: optionId, totalVotes: 1 });
    const again = await h.post(`/api/feed/posts/${id}/vote`, AARAV, { optionId });
    expect(again.status).toBe(409);
    expect(again.body.error.message).toBe('You already voted.');
    expect((await h.post(`/api/feed/posts/${id}/vote`, MEERA, { optionId: 'nope' })).status).toBe(400);
    expect((await h.post(`/api/feed/posts/${UNKNOWN}/vote`, MEERA, { optionId })).status).toBe(404);
    expect((await h.post(`/api/feed/posts/${id}/vote`, undefined, { optionId })).status).toBe(401);
    expect((await h.post('/api/feed/posts', KABIR, pollPost({ pollOptions: ['a', 'b', 'c', 'd', 'e'] }))).status).toBe(400);
  });
});
