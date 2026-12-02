import { describe, expect, it } from 'vitest';
import type { PollDays } from '@circle/shared';
import { createMockApi } from './index';

const DAY_MS = 24 * 60 * 60 * 1000;
const start = new Date('2026-12-01T10:00:00Z');

/** A mock on a movable clock, with one poll of mine. */
async function withPoll(pollDays?: PollDays) {
  let t = start;
  const api = createMockApi({ signedIn: true, now: () => t });
  const post = await api.feed.create({ flair: 'food', text: 'Kathi or canteen?', anonymous: true, pollOptions: ['Kathi', 'Canteen'], ...(pollDays ? { pollDays } : {}) });
  return { api, post, at: (ms: number) => (t = new Date(start.getTime() + ms)) };
}

describe('mock polls', () => {
  it('stays open 1 day by default, or the days asked for', async () => {
    expect((await withPoll()).post.poll?.endsAt).toBe('2026-12-02T10:00:00.000Z');
    expect((await withPoll(7)).post.poll?.endsAt).toBe('2026-12-08T10:00:00.000Z');
  });

  it('sends no per-option counts before I vote', async () => {
    const { api, post } = await withPoll(3);
    expect(post.poll).toMatchObject({ status: 'not_voted', totalVotes: 0 });
    expect(post.poll?.options.every((o) => !('votes' in o))).toBe(true);
    expect(JSON.stringify((await api.feed.list({ sort: 'new', flair: 'all' })).posts[0]!.poll)).not.toMatch(/"votes"/);
  });

  it('takes one final vote', async () => {
    const { api, post } = await withPoll();
    const voted = await api.feed.vote(post.id, 'o2');
    expect(voted.poll).toMatchObject({ status: 'voted', myOptionId: 'o2', totalVotes: 1, options: [{ votes: 0 }, { votes: 1 }] });
    await expect(api.feed.vote(post.id, 'o1')).rejects.toMatchObject({ code: 'conflict', message: 'You already voted.' });
  });

  it('closes at endsAt: results for everyone, no more votes', async () => {
    const { api, post, at } = await withPoll();
    at(DAY_MS - 1);
    expect((await api.feed.get(post.id)).poll?.status).toBe('not_voted');
    at(DAY_MS);
    expect((await api.feed.get(post.id)).poll).toEqual({
      status: 'closed', myOptionId: null, totalVotes: 0, endsAt: '2026-12-02T10:00:00.000Z',
      options: [{ id: 'o1', label: 'Kathi', votes: 0 }, { id: 'o2', label: 'Canteen', votes: 0 }],
    });
    await expect(api.feed.vote(post.id, 'o1')).rejects.toMatchObject({ code: 'conflict', message: 'This poll has closed.' });
  });

  it('keeps my pick on a closed poll I voted in', async () => {
    const { api, post, at } = await withPoll();
    await api.feed.vote(post.id, 'o1');
    at(2 * DAY_MS);
    expect((await api.feed.get(post.id)).poll).toMatchObject({ status: 'closed', myOptionId: 'o1', totalVotes: 1 });
  });
});
