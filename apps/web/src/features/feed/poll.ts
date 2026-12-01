import type { PollView } from '@circle/shared';
import { plural } from '../../lib/format';

/**
 * Poll display rules. The poll is `open → closed` (at `endsAt`); per student `not_voted → voted`
 * (once). Results show after voting, and to everyone once closed — docs/TECH.md → State machines → Poll / vote.
 */

/** Whole-number percentages for each option. 0 when nobody has voted. */
export function pollPercents(options: ReadonlyArray<{ votes: number }>): number[] {
  const total = options.reduce((sum, o) => sum + o.votes, 0);
  return options.map((o) => (total === 0 ? 0 : Math.round((o.votes * 100) / total)));
}

/** "6h left", "45m left", "2d left", or "Ended". */
export function timeLeft(endsAt: string, now: number): string {
  const mins = Math.floor((new Date(endsAt).getTime() - now) / 60_000);
  if (mins <= 0) return 'Ended';
  if (mins < 60) return `${mins}m left`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h left`;
  return `${Math.floor(hrs / 24)}d left`;
}

export const isPollClosed = (poll: PollView, now: number) => new Date(poll.endsAt).getTime() <= now;

/** "312 votes · 6h left · Your vote is private", or "312 votes · Ended · Poll closed". */
export function pollMeta(poll: PollView, now: number): string {
  if (poll.status === 'closed') return `${plural(poll.totalVotes, 'vote')} · Ended · Poll closed`;
  const tail = poll.status === 'voted' ? 'Your vote is private' : isPollClosed(poll, now) ? 'Poll closed' : 'Results after you vote';
  return `${plural(poll.totalVotes, 'vote')} · ${timeLeft(poll.endsAt, now)} · ${tail}`;
}
