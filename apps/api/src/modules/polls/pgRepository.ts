import type { Db } from '../../db/transaction';
import type { PollsRepository } from './repository';
import type { PollRecord } from './types';

interface PollOptionRow {
  post_id: string;
  ends_at: Date;
  id: string;
  label: string;
  votes: number;
}

/** Connected as `circle_content`. */
export function createPgPollsRepository(db: Db): PollsRepository {
  return {
    async create(postId, labels, endsAt) {
      await db.transaction(async (client) => {
        await client.query('INSERT INTO content.polls (post_id, ends_at) VALUES ($1, $2)', [postId, endsAt]);
        await client.query(
          `INSERT INTO content.poll_options (post_id, position, label)
           SELECT $1, o.position - 1, o.label FROM unnest($2::text[]) WITH ORDINALITY AS o (label, position)`,
          [postId, labels],
        );
      });
    },
    async findByPosts(postIds) {
      if (postIds.length === 0) return [];
      const { rows } = await db.query<PollOptionRow>(
        `SELECT p.post_id, p.ends_at, o.id, o.label, o.votes
         FROM content.polls p JOIN content.poll_options o ON o.post_id = p.post_id
         WHERE p.post_id = ANY($1::uuid[]) ORDER BY p.post_id, o.position`,
        [postIds],
      );
      const byPost = new Map<string, PollRecord>();
      for (const r of rows) {
        const poll = byPost.get(r.post_id) ?? { postId: r.post_id, endsAt: r.ends_at, options: [] };
        poll.options.push({ id: r.id, label: r.label, votes: r.votes });
        byPost.set(r.post_id, poll);
      }
      return [...byPost.values()];
    },
    async choicesOf(authorId, postIds) {
      if (postIds.length === 0) return new Map();
      const { rows } = await db.query<{ post_id: string; option_id: string }>(
        'SELECT post_id, option_id FROM content.poll_votes WHERE author_id = $1 AND post_id = ANY($2::uuid[])',
        [authorId, postIds],
      );
      return new Map(rows.map((r) => [r.post_id, r.option_id]));
    },
    async vote(postId, authorId, optionId, at) {
      return db.transaction(async (client) => {
        // The primary key (post_id, author_id) makes a second vote, even a concurrent one, a no-op.
        const inserted = await client.query(
          `INSERT INTO content.poll_votes (post_id, author_id, option_id, created_at) VALUES ($1, $2, $3, $4)
           ON CONFLICT (post_id, author_id) DO NOTHING`,
          [postId, authorId, optionId, at],
        );
        if (!inserted.rowCount) return false;
        await client.query('UPDATE content.poll_options SET votes = votes + 1 WHERE post_id = $1 AND id = $2', [postId, optionId]);
        return true;
      });
    },
  };
}
