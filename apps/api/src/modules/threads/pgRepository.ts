import type { Db } from '../../db/transaction';
import type { ReplyStatus } from './replyState';
import type { ThreadsRepository } from './repository';
import type { ReplyRecord } from './types';

interface ReplyRow {
  id: string;
  post_id: string;
  author_id: string;
  anonymous: boolean;
  parent_id: string | null;
  reply_to_id: string | null;
  text: string;
  status: ReplyStatus;
  upvotes: number;
  created_at: Date;
  removed_at: Date | null;
}

const SELECT = `SELECT r.id, r.post_id, r.author_id, r.anonymous, r.parent_id, r.reply_to_id, r.text, r.status,
    r.upvotes, r.created_at, r.removed_at
  FROM content.replies r`;

function toRecord(r: ReplyRow): ReplyRecord {
  return {
    id: r.id,
    postId: r.post_id,
    authorId: r.author_id,
    anonymous: r.anonymous,
    parentId: r.parent_id,
    replyToId: r.reply_to_id,
    text: r.text,
    status: r.status,
    upvotes: r.upvotes,
    createdAt: r.created_at,
    removedAt: r.removed_at,
  };
}

/** Connected as `circle_content`. */
export function createPgThreadsRepository(db: Db): ThreadsRepository {
  async function findById(id: string): Promise<ReplyRecord | null> {
    const { rows } = await db.query<ReplyRow>(`${SELECT} WHERE r.id = $1`, [id]);
    return rows[0] ? toRecord(rows[0]) : null;
  }

  return {
    async insert(n) {
      const { rows } = await db.query<ReplyRow>(
        `INSERT INTO content.replies (post_id, author_id, anonymous, parent_id, reply_to_id, text, status, upvotes, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'published', 0, $7)
         RETURNING id, post_id, author_id, anonymous, parent_id, reply_to_id, text, status, upvotes, created_at, removed_at`,
        [n.postId, n.authorId, n.anonymous, n.parentId, n.replyToId, n.text, n.createdAt],
      );
      if (!rows[0]) throw new Error('Reply insert returned no row');
      return toRecord(rows[0]);
    },
    findById,
    async listForPost(postId) {
      const { rows } = await db.query<ReplyRow>(`${SELECT} WHERE r.post_id = $1 ORDER BY r.created_at, r.id`, [postId]);
      return rows.map(toRecord);
    },
    async remove(id, at) {
      const { rowCount } = await db.query(
        `UPDATE content.replies SET status = 'removed', removed_at = $2 WHERE id = $1 AND status = 'published'`,
        [id, at],
      );
      return rowCount ? findById(id) : null;
    },
    async setUpvote(replyId, authorId, on, at) {
      return db.transaction(async (client) => {
        // Every upvote change takes this lock, so the count stays exact.
        const locked = await client.query(
          `SELECT id FROM content.replies WHERE id = $1 AND status = 'published' FOR UPDATE`,
          [replyId],
        );
        if (!locked.rowCount) return null;
        const changed = on
          ? await client.query(
              `INSERT INTO content.reply_upvotes (reply_id, author_id, created_at) VALUES ($1, $2, $3)
               ON CONFLICT (reply_id, author_id) DO NOTHING`,
              [replyId, authorId, at],
            )
          : await client.query('DELETE FROM content.reply_upvotes WHERE reply_id = $1 AND author_id = $2', [replyId, authorId]);
        if (changed.rowCount) {
          await client.query('UPDATE content.replies SET upvotes = upvotes + $2 WHERE id = $1', [replyId, on ? 1 : -1]);
        }
        const { rows } = await client.query<ReplyRow>(`${SELECT} WHERE r.id = $1`, [replyId]);
        if (!rows[0]) throw new Error('Locked reply vanished');
        return { reply: toRecord(rows[0]), changed: (changed.rowCount ?? 0) > 0 };
      });
    },
    async upvotedBy(authorId, replyIds) {
      if (replyIds.length === 0) return new Set();
      const { rows } = await db.query<{ reply_id: string }>(
        'SELECT reply_id FROM content.reply_upvotes WHERE author_id = $1 AND reply_id = ANY($2::uuid[])',
        [authorId, replyIds],
      );
      return new Set(rows.map((r) => r.reply_id));
    },
    async publishedTexts(replyIds) {
      if (replyIds.length === 0) return new Map();
      const { rows } = await db.query<{ id: string; text: string }>(
        `SELECT id, text FROM content.replies WHERE id = ANY($1::uuid[]) AND status = 'published'`,
        [replyIds],
      );
      return new Map(rows.map((r) => [r.id, r.text]));
    },
    async countPublished(postIds) {
      if (postIds.length === 0) return new Map();
      const { rows } = await db.query<{ post_id: string; n: number }>(
        `SELECT post_id, count(*)::int AS n FROM content.replies
         WHERE post_id = ANY($1::uuid[]) AND status = 'published' GROUP BY post_id`,
        [postIds],
      );
      return new Map(rows.map((r) => [r.post_id, r.n]));
    },
  };
}
