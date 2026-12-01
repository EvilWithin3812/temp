import { describe, expect, it } from 'vitest';
import type { PollView } from '@circle/shared';
import { pollMeta, pollPercents, timeLeft } from './poll';

const now = new Date('2026-11-29T12:00:00Z').getTime();
const inHours = (h: number) => new Date(now + h * 3_600_000).toISOString();

describe('poll display', () => {
  it('computes rounded percentages', () => {
    expect(pollPercents([{ votes: 144 }, { votes: 88 }, { votes: 61 }, { votes: 20 }])).toEqual([46, 28, 19, 6]);
    expect(pollPercents([{ votes: 0 }, { votes: 0 }])).toEqual([0, 0]);
  });

  it('formats time left', () => {
    expect(timeLeft(inHours(6.5), now)).toBe('6h left');
    expect(timeLeft(inHours(0.5), now)).toBe('30m left');
    expect(timeLeft(inHours(50), now)).toBe('2d left');
    expect(timeLeft(inHours(-1), now)).toBe('Ended');
  });

  it('says results come after voting, and that votes are private once cast', () => {
    const open: PollView = { status: 'not_voted', options: [{ id: 'a', label: 'A' }], totalVotes: 312, endsAt: inHours(6) };
    expect(pollMeta(open, now)).toBe('312 votes · 6h left · Results after you vote');
    const voted: PollView = { status: 'voted', options: [{ id: 'a', label: 'A', votes: 1 }], myOptionId: 'a', totalVotes: 1, endsAt: inHours(6) };
    expect(pollMeta(voted, now)).toBe('1 vote · 6h left · Your vote is private');
  });

  it('says a closed poll has ended, whatever the local clock says', () => {
    const closed: PollView = { status: 'closed', options: [{ id: 'a', label: 'A', votes: 2 }], myOptionId: null, totalVotes: 2, endsAt: inHours(1) };
    expect(pollMeta(closed, now)).toBe('2 votes · Ended · Poll closed');
  });
});
