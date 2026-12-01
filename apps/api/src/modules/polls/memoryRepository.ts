import { randomUUID } from 'node:crypto';
import type { PollsRepository } from './repository';
import type { PollRecord } from './types';

export function createMemoryPollsRepository(): PollsRepository {
  const polls = new Map<string, PollRecord>();
  /** `${postId}:${authorId}` → option id */
  const votes = new Map<string, string>();
  const copy = (p: PollRecord): PollRecord => ({ ...p, options: p.options.map((o) => ({ ...o })) });

  return {
    async create(postId, labels, endsAt) {
      polls.set(postId, { postId, endsAt, options: labels.map((label) => ({ id: randomUUID(), label, votes: 0 })) });
    },
    async findByPosts(postIds) {
      return postIds.flatMap((id) => {
        const p = polls.get(id);
        return p ? [copy(p)] : [];
      });
    },
    async choicesOf(authorId, postIds) {
      const out = new Map<string, string>();
      for (const id of postIds) {
        const optionId = votes.get(`${id}:${authorId}`);
        if (optionId) out.set(id, optionId);
      }
      return out;
    },
    async vote(postId, authorId, optionId) {
      const option = polls.get(postId)?.options.find((o) => o.id === optionId);
      if (!option) throw new Error('Option is not part of this poll');
      const key = `${postId}:${authorId}`;
      if (votes.has(key)) return false;
      votes.set(key, optionId);
      option.votes += 1;
      return true;
    },
  };
}
