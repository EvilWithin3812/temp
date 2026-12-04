import type { Queryable } from '../../db/transaction';
import type { StoredLostStatus } from './itemState';
import type { LostFoundRepository } from './repository';
import type { LostItemRecord } from './types';

interface LostItemRow {
  id: string;
  poster_author_id: string;
  kind: LostItemRecord['kind'];
  what: string;
  place: string;
  happened_at: Date;
  check_question: string | null;
  anonymous: boolean;
  status: StoredLostStatus;
  created_at: Date;
  resolved_at: Date | null;
}

const COLUMNS =
  'id, poster_author_id, kind, what, place, happened_at, check_question, anonymous, status, created_at, resolved_at';

function toRecord(r: LostItemRow): LostItemRecord {
  return {
    id: r.id,
    posterAuthorId: r.poster_author_id,
    kind: r.kind,
    what: r.what,
    place: r.place,
    happenedAt: r.happened_at,
    checkQuestion: r.check_question,
    anonymous: r.anonymous,
    status: r.status,
    createdAt: r.created_at,
    resolvedAt: r.resolved_at,
  };
}

/** Connected as `circle_content`. On a `Db`, `insert` joins the caller's unit of work (an item and its photo). */
export function createPgLostFoundRepository(pool: Queryable): LostFoundRepository {
  return {
    async insert(n) {
      const { rows } = await pool.query<LostItemRow>(
        `INSERT INTO content.lost_items (poster_author_id, kind, what, place, happened_at, check_question, anonymous, status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8)
         RETURNING ${COLUMNS}`,
        [n.posterAuthorId, n.kind, n.what, n.place, n.happenedAt, n.checkQuestion, n.anonymous, n.createdAt],
      );
      const row = rows[0];
      if (!row) throw new Error('Lost item insert returned no row');
      return toRecord(row);
    },
    async endedAmong(ids, cutoff, postedBefore) {
      if (ids.length === 0) return [];
      const { rows } = await pool.query<{ id: string }>(
        `SELECT id FROM content.lost_items WHERE id = ANY($1::uuid[])
           AND ((status = 'resolved' AND resolved_at < $2) OR created_at < $3)`,
        [ids, cutoff, postedBefore],
      );
      return rows.map((r) => r.id);
    },
    async findById(id) {
      const { rows } = await pool.query<LostItemRow>(`SELECT ${COLUMNS} FROM content.lost_items WHERE id = $1`, [id]);
      return rows[0] ? toRecord(rows[0]) : null;
    },
    async listBrowsable(postedSince, resolvedSince) {
      const { rows } = await pool.query<LostItemRow>(
        `SELECT ${COLUMNS} FROM content.lost_items
         WHERE (status = 'open' AND created_at > $1) OR (status = 'resolved' AND resolved_at > $2)
         ORDER BY created_at DESC, id`,
        [postedSince, resolvedSince],
      );
      return rows.map(toRecord);
    },
    async listByPoster(posterAuthorId) {
      const { rows } = await pool.query<LostItemRow>(
        `SELECT ${COLUMNS} FROM content.lost_items WHERE poster_author_id = $1 ORDER BY created_at DESC, id`,
        [posterAuthorId],
      );
      return rows.map(toRecord);
    },
    async resolve(id, at) {
      const { rows } = await pool.query<LostItemRow>(
        `UPDATE content.lost_items SET status = 'resolved', resolved_at = $2
         WHERE id = $1 AND status = 'open'
         RETURNING ${COLUMNS}`,
        [id, at],
      );
      return rows[0] ? toRecord(rows[0]) : null;
    },
  };
}
