import type { PollRecord } from './types';

export interface PollsRepository {
  /** Inserts the poll and its options (in order, no votes). Joins the caller's unit of work. */
  create(postId: string, labels: readonly string[], endsAt: Date): Promise<void>;
  /** The polls of those posts that have one, options in order. */
  findByPosts(postIds: readonly string[]): Promise<PollRecord[]>;
  /** The option the person chose, per poll they voted in (post id → option id). */
  choicesOf(authorId: string, postIds: readonly string[]): Promise<Map<string, string>>;
  /**
   * Records the vote and counts it on the option, in one transaction. False (and nothing
   * changes) if the person already voted in this poll. The option must belong to the poll.
   */
  vote(postId: string, authorId: string, optionId: string, at: Date): Promise<boolean>;
}
