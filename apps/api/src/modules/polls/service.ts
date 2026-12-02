import type { PollDays, PollView } from '@circle/shared';
import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import type { Viewer } from '../auth';
import { assertCanVote, pollEndsAt, pollPhase, pollStatus } from './pollState';
import type { PollsRepository } from './repository';
import type { PollRecord } from './types';
import type { StatsCounter } from '../stats';

/**
 * Polls on feed posts (docs/TECH.md → Community feed, build step 3). Owned by the polls module.
 * The feed creates a post's poll, asks for its view per person, and passes votes on; the polls
 * module never reads posts. Counts are sent only after voting, or to everyone once closed.
 */
export interface PollsService {
  /** The poll of a new post, ending `days` after `createdAt`. Joins the caller's unit of work. */
  create(postId: string, poll: { options: readonly string[]; days: PollDays; createdAt: Date }): Promise<void>;
  /** The poll as this person sees it, for those posts that have one. */
  viewsFor(viewer: Viewer, postIds: readonly string[]): Promise<Map<string, PollView>>;
  /**
   * One final vote. 400 if the post has no poll or the option isn't one of its options; 409 if the
   * poll has closed or the person already voted. The caller checks the post is published.
   */
  vote(viewer: Viewer, postId: string, optionId: string): Promise<void>;
  /** Post id → `ends_at`, for those of `postIds` whose poll has closed (notifications' `EndedPolls`). */
  endedAmong(postIds: readonly string[]): Promise<Map<string, Date>>;
}

export interface PollsServiceDeps {
  repo: PollsRepository;
  /** Admin page counter: poll votes. */
  stats: StatsCounter;
  now: Clock;
}

function toView(p: PollRecord, myOptionId: string | null, now: Date): PollView {
  const totalVotes = p.options.reduce((sum, o) => sum + o.votes, 0);
  const endsAt = p.endsAt.toISOString();
  const withVotes = () => p.options.map(({ id, label, votes }) => ({ id, label, votes }));
  const status = pollStatus(p.endsAt, now, myOptionId !== null);
  if (status === 'closed') return { status, options: withVotes(), myOptionId, totalVotes, endsAt };
  if (status === 'voted' && myOptionId !== null) return { status, options: withVotes(), myOptionId, totalVotes, endsAt };
  // Not voted and still open: no per-option counts, so the results can't sway the vote.
  return { status: 'not_voted', options: p.options.map(({ id, label }) => ({ id, label })), totalVotes, endsAt };
}

export function createPollsService({ repo, stats, now }: PollsServiceDeps): PollsService {
  return {
    async create(postId, { options, days, createdAt }) {
      await repo.create(postId, options, pollEndsAt(createdAt, days));
    },

    async viewsFor(viewer, postIds) {
      if (postIds.length === 0) return new Map();
      const [polls, choices] = await Promise.all([repo.findByPosts(postIds), repo.choicesOf(viewer.authorId, postIds)]);
      const at = now();
      return new Map(polls.map((p) => [p.postId, toView(p, choices.get(p.postId) ?? null, at)]));
    },

    async vote(viewer, postId, optionId) {
      const [[poll], choices] = await Promise.all([repo.findByPosts([postId]), repo.choicesOf(viewer.authorId, [postId])]);
      if (!poll) throw new AppError('invalid', 'This post has no poll.');
      if (!poll.options.some((o) => o.id === optionId)) throw new AppError('invalid', 'optionId: not an option of this poll');
      const at = now();
      assertCanVote(poll.endsAt, at, choices.has(postId));
      // A concurrent second vote loses at the database: same answer as voting twice.
      if (!(await repo.vote(postId, viewer.authorId, optionId, at))) throw new AppError('conflict', 'You already voted.');
      await stats.count('poll.voted');
    },

    async endedAmong(postIds) {
      if (postIds.length === 0) return new Map();
      const at = now();
      const polls = await repo.findByPosts(postIds);
      return new Map(polls.filter((p) => pollPhase(p.endsAt, at) === 'closed').map((p) => [p.postId, p.endsAt]));
    },
  };
}
