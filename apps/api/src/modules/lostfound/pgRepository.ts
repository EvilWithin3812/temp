import type { Pool } from 'pg';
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
  has_photo: boolean;
}

const COLUMNS = `i.id, i.poster_author_id, i.kind, i.what, i.place, i.happened_at, i.check_question, i.anonymous,
  i.status, i.created_at, i.resolved_at,
  EXISTS (SELECT 1 FROM content.lost_item_photos p WHERE p.item_id = i.id) AS has_photo`;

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
    hasPhoto: r.has_photo,
  };
}

/** Connected as `circle_content`. */
export function createPgLostFoundRepository(pool: Pool): LostFoundRepository {
  async function findById(id: string): Promise<LostItemRecord | null> {
    const { rows } = await pool.query<LostItemRow>(`SELECT ${COLUMNS} FROM content.lost_items i WHERE i.id = $1`, [id]);
    return rows[0] ? toRecord(rows[0]) : null;
  }

  return {
    async insert(n) {
      const { rows } = await pool.query<{ id: string }>(
        `INSERT INTO content.lost_items (poster_author_id, kind, what, place, happened_at, check_question, anonymous, status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8)
         RETURNING id`,
        [n.posterAuthorId, n.kind, n.what, n.place, n.happenedAt, n.checkQuestion, n.anonymous, n.createdAt],
      );
      const created = rows[0] ? await findById(rows[0].id) : null;
      if (!created) throw new Error('Lost item insert returned no row');
      return created;
    },
    findById,
    async listBrowsable(postedSince, resolvedSince) {
      const { rows } = await pool.query<LostItemRow>(
        `SELECT ${COLUMNS} FROM content.lost_items i
         WHERE (i.status = 'open' AND i.created_at > $1) OR (i.status = 'resolved' AND i.resolved_at > $2)
         ORDER BY i.created_at DESC, i.id`,
        [postedSince, resolvedSince],
      );
      return rows.map(toRecord);
    },
    async listByPoster(posterAuthorId) {
      const { rows } = await pool.query<LostItemRow>(
        `SELECT ${COLUMNS} FROM content.lost_items i WHERE i.poster_author_id = $1 ORDER BY i.created_at DESC, i.id`,
        [posterAuthorId],
      );
      return rows.map(toRecord);
    },
    async resolve(id, at) {
      const { rowCount } = await pool.query(
        `UPDATE content.lost_items SET status = 'resolved', resolved_at = $2 WHERE id = $1 AND status = 'open'`,
        [id, at],
      );
      return rowCount ? findById(id) : null;
    },
    async putPhoto(itemId, jpeg, at) {
      await pool.query(
        `INSERT INTO content.lost_item_photos (item_id, content_type, bytes, uploaded_at) VALUES ($1, 'image/jpeg', $2, $3)
         ON CONFLICT (item_id) DO UPDATE SET bytes = EXCLUDED.bytes, uploaded_at = EXCLUDED.uploaded_at`,
        [itemId, jpeg, at],
      );
    },
    async getPhoto(itemId) {
      const { rows } = await pool.query<{ bytes: Buffer }>(
        'SELECT bytes FROM content.lost_item_photos WHERE item_id = $1',
        [itemId],
      );
      return rows[0]?.bytes ?? null;
    },
  };
}
