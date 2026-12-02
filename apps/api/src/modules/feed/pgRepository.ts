import type { Db } from '../../db/transaction';
import type { PostStatus } from './postState';
import type { FeedRepository } from './repository';
import type { FeedFilter, PostRecord } from './types';

interface PostRow {
  id: string;
  author_id: string;
  anonymous: boolean;
  flair: PostRecord['flair'];
  text: string;
  status: PostStatus;
  upvotes: number;
  hot_score: number;
  created_at: Date;
  removed_at: Date | null;
}

const COLUMNS = 'p.id, p.author_id, p.anonymous, p.flair, p.text, p.status, p.upvotes, p.hot_score, p.created_at, p.removed_at';

function toRecord(r: PostRow): PostRecord {
  return {
    id: r.id,
    authorId: r.author_id,
    anonymous: r.anonymous,
    flair: r.flair,
    text: r.text,
    status: r.status,
    upvotes: r.upvotes,
    hotScore: r.hot_score,
    createdAt: r.created_at,
    removedAt: r.removed_at,
  };
}

/** `q` as a literal ILIKE "contains" pattern: `\`, `%` and `_` are escaped. */
function containsPattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** The SQL for one feed page: published only, optional flair and text, keyset after (key, id). */
function feedSql(f: FeedFilter): { sql: string; params: unknown[] } {
  const params: unknown[] = [];
  const param = (v: unknown) => `$${params.push(v)}`;
  const where = [`p.status = 'published'`];
  if (f.flair) where.push(`p.flair = ${param(f.flair)}`);
  if (f.q) where.push(`p.text ILIKE ${param(containsPattern(f.q))} ESCAPE '\\'`);
  const key = f.sort === 'hot' ? 'p.hot_score' : 'p.created_at';
  if (f.after) {
    const value = f.after.sort === 'hot' ? `${param(f.after.score)}::float8` : `${param(f.after.createdAt)}::timestamptz`;
    where.push(`(${key}, p.id) < (${value}, ${param(f.after.id)}::uuid)`);
  }
  const sql = `SELECT ${COLUMNS} FROM content.posts p WHERE ${where.join(' AND ')}
    ORDER BY ${key} DESC, p.id DESC LIMIT ${param(f.limit)}`;
  return { sql, params };
}

/** Connected as `circle_content`. `insert` joins the caller's unit of work (a post and its poll). */
export function createPgFeedRepository(db: Db): FeedRepository {
  return {
    async insert(n) {
      const { rows } = await db.query<PostRow>(
        `INSERT INTO content.posts AS p (author_id, anonymous, flair, text, status, upvotes, hot_score, created_at)
         VALUES ($1, $2, $3, $4, 'published', 0, $5, $6)
         RETURNING ${COLUMNS}`,
        [n.authorId, n.anonymous, n.flair, n.text, n.hotScore, n.createdAt],
      );
      if (!rows[0]) throw new Error('Post insert returned no row');
      return toRecord(rows[0]);
    },
    async findById(id) {
      const { rows } = await db.query<PostRow>(`SELECT ${COLUMNS} FROM content.posts p WHERE p.id = $1`, [id]);
      return rows[0] ? toRecord(rows[0]) : null;
    },
    async listFeed(filter) {
      const { sql, params } = feedSql(filter);
      const { rows } = await db.query<PostRow>(sql, params);
      return rows.map(toRecord);
    },
    async listByAuthor(authorId, limit) {
      const { rows } = await db.query<PostRow>(
        `SELECT ${COLUMNS} FROM content.posts p WHERE p.author_id = $1 AND p.status = 'published'
         ORDER BY p.created_at DESC, p.id DESC LIMIT $2`,
        [authorId, limit],
      );
      return rows.map(toRecord);
    },
    async countPublishedSince(since, flair) {
      const { rows } = await db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM content.posts
         WHERE status = 'published' AND created_at > $1 AND ($2::text IS NULL OR flair = $2)`,
        [since, flair ?? null],
      );
      return rows[0]?.n ?? 0;
    },
    async publishedIdsByAuthor(authorId) {
      const { rows } = await db.query<{ id: string }>(
        `SELECT id FROM content.posts WHERE author_id = $1 AND status = 'published'`,
        [authorId],
      );
      return rows.map((r) => r.id);
    },
    async publishedTexts(ids) {
      if (ids.length === 0) return new Map();
      const { rows } = await db.query<{ id: string; text: string }>(
        `SELECT id, text FROM content.posts WHERE id = ANY($1::uuid[]) AND status = 'published'`,
        [ids],
      );
      return new Map(rows.map((r) => [r.id, r.text]));
    },
    async listSaved(authorId, limit) {
      const { rows } = await db.query<PostRow>(
        `SELECT ${COLUMNS} FROM content.post_saves s JOIN content.posts p ON p.id = s.post_id
         WHERE s.author_id = $1 AND p.status = 'published'
         ORDER BY s.created_at DESC, p.id DESC LIMIT $2`,
        [authorId, limit],
      );
      return rows.map(toRecord);
    },
    async remove(id, at) {
      const { rows } = await db.query<PostRow>(
        `UPDATE content.posts p SET status = 'removed', removed_at = $2 WHERE p.id = $1 AND p.status = 'published'
         RETURNING ${COLUMNS}`,
        [id, at],
      );
      return rows[0] ? toRecord(rows[0]) : null;
    },
    async setUpvote(postId, authorId, on, at, rescore) {
      return db.transaction(async (client) => {
        // Every upvote change takes this lock, so the count read here stays current until COMMIT.
        const locked = await client.query<PostRow>(
          `SELECT ${COLUMNS} FROM content.posts p WHERE p.id = $1 AND p.status = 'published' FOR UPDATE`,
          [postId],
        );
        const row = locked.rows[0];
        if (!row) return null;
        const changed = on
          ? await client.query(
              `INSERT INTO content.post_upvotes (post_id, author_id, created_at) VALUES ($1, $2, $3)
               ON CONFLICT (post_id, author_id) DO NOTHING`,
              [postId, authorId, at],
            )
          : await client.query('DELETE FROM content.post_upvotes WHERE post_id = $1 AND author_id = $2', [postId, authorId]);
        if (!changed.rowCount) return { post: toRecord(row), changed: false };
        const upvotes = row.upvotes + (on ? 1 : -1);
        const { rows } = await client.query<PostRow>(
          `UPDATE content.posts p SET upvotes = $2, hot_score = $3 WHERE p.id = $1 RETURNING ${COLUMNS}`,
          [postId, upvotes, rescore(upvotes, row.created_at)],
        );
        if (!rows[0]) throw new Error('Locked post vanished');
        return { post: toRecord(rows[0]), changed: true };
      });
    },
    async setSave(postId, authorId, on, at) {
      const { rowCount } = on
        ? await db.query(
            `INSERT INTO content.post_saves (author_id, post_id, created_at) VALUES ($1, $2, $3)
             ON CONFLICT (author_id, post_id) DO NOTHING`,
            [authorId, postId, at],
          )
        : await db.query('DELETE FROM content.post_saves WHERE author_id = $1 AND post_id = $2', [authorId, postId]);
      return (rowCount ?? 0) > 0;
    },
    async marksOf(authorId, postIds) {
      if (postIds.length === 0) return { upvoted: new Set(), saved: new Set() };
      const { rows } = await db.query<{ post_id: string; kind: 'upvote' | 'save' }>(
        `SELECT post_id, 'upvote' AS kind FROM content.post_upvotes WHERE author_id = $1 AND post_id = ANY($2::uuid[])
         UNION ALL
         SELECT post_id, 'save' AS kind FROM content.post_saves WHERE author_id = $1 AND post_id = ANY($2::uuid[])`,
        [authorId, postIds],
      );
      return {
        upvoted: new Set(rows.filter((r) => r.kind === 'upvote').map((r) => r.post_id)),
        saved: new Set(rows.filter((r) => r.kind === 'save').map((r) => r.post_id)),
      };
    },
  };
}
