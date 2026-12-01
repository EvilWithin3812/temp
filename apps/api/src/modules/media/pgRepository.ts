import type { MediaPurpose } from '@circle/shared';
import type { Db } from '../../db/transaction';
import type { MediaStatus } from './mediaState';
import type { MediaRepository } from './repository';
import type { MediaRecord } from './types';

interface MediaRow {
  id: string;
  author_id: string;
  purpose: MediaPurpose;
  status: MediaStatus;
  bytes: number;
  width: number | null;
  height: number | null;
  created_at: Date;
  ready_at: Date | null;
  attached_at: Date | null;
}

const COLUMNS = 'id, author_id, purpose, status, bytes, width, height, created_at, ready_at, attached_at';

function toRecord(r: MediaRow): MediaRecord {
  return {
    id: r.id,
    authorId: r.author_id,
    purpose: r.purpose,
    status: r.status,
    bytes: r.bytes,
    width: r.width,
    height: r.height,
    createdAt: r.created_at,
    readyAt: r.ready_at,
    attachedAt: r.attached_at,
  };
}

/** The link table per purpose, and its owner column. Fixed strings, never input. */
const LINKS: Record<MediaPurpose, { table: string; owner: string }> = {
  post: { table: 'content.post_media', owner: 'post_id' },
  listing: { table: 'content.listing_photos', owner: 'listing_id' },
};

/** Connected as `circle_content`. `attach` joins the caller's unit of work (a post or listing and its photos). */
export function createPgMediaRepository(db: Db): MediaRepository {
  return {
    async insert(m) {
      const { rows } = await db.query<MediaRow>(
        `INSERT INTO content.media (id, author_id, purpose, bytes, created_at) VALUES ($1, $2, $3, $4, $5)
         RETURNING ${COLUMNS}`,
        [m.id, m.authorId, m.purpose, m.bytes, m.createdAt],
      );
      return toRecord(rows[0]!);
    },
    async findById(id) {
      const { rows } = await db.query<MediaRow>(`SELECT ${COLUMNS} FROM content.media WHERE id = $1`, [id]);
      return rows[0] ? toRecord(rows[0]) : null;
    },
    async findByIds(ids) {
      if (ids.length === 0) return [];
      const { rows } = await db.query<MediaRow>(`SELECT ${COLUMNS} FROM content.media WHERE id = ANY($1::uuid[])`, [ids]);
      return rows.map(toRecord);
    },
    async deleteRequestedBefore(before) {
      const { rows } = await db.query<{ id: string }>(
        `DELETE FROM content.media WHERE status = 'requested' AND created_at < $1 RETURNING id`,
        [before],
      );
      return rows.map((r) => r.id);
    },
    async markReady(id, { width, height }, at) {
      const { rows } = await db.query<MediaRow>(
        `UPDATE content.media SET status = 'ready', width = $2, height = $3, ready_at = $4
         WHERE id = $1 AND status = 'requested' RETURNING ${COLUMNS}`,
        [id, width, height, at],
      );
      return rows[0] ? toRecord(rows[0]) : null;
    },
    async attach(authorId, owner, mediaIds, at) {
      const { table, owner: ownerColumn } = LINKS[owner.purpose];
      return db.transaction(async (client) => {
        // Lock the rows, then check every one; a concurrent attach of the same id waits and then fails.
        const { rows } = await client.query<{ id: string }>(
          `SELECT id FROM content.media
           WHERE id = ANY($1::uuid[]) AND author_id = $2 AND purpose = $3 AND status = 'ready'
           FOR UPDATE`,
          [mediaIds, authorId, owner.purpose],
        );
        if (new Set(mediaIds).size !== mediaIds.length || rows.length !== mediaIds.length) return false;
        await client.query(
          `UPDATE content.media SET status = 'attached', attached_at = $2 WHERE id = ANY($1::uuid[])`,
          [mediaIds, at],
        );
        await client.query(
          `INSERT INTO ${table} (${ownerColumn}, media_id, position)
           SELECT $1, m.id, m.position - 1 FROM unnest($2::uuid[]) WITH ORDINALITY AS m (id, position)`,
          [owner.id, mediaIds],
        );
        return true;
      });
    },
    async idsFor(purpose, ownerIds) {
      if (ownerIds.length === 0) return new Map();
      const { table, owner } = LINKS[purpose];
      const { rows } = await db.query<{ owner_id: string; media_id: string }>(
        `SELECT ${owner} AS owner_id, media_id FROM ${table} WHERE ${owner} = ANY($1::uuid[]) ORDER BY ${owner}, position`,
        [ownerIds],
      );
      const out = new Map<string, string[]>();
      for (const r of rows) out.set(r.owner_id, [...(out.get(r.owner_id) ?? []), r.media_id]);
      return out;
    },
    async deleteMany(ids) {
      if (ids.length === 0) return;
      // Links go with them (ON DELETE CASCADE).
      await db.query('DELETE FROM content.media WHERE id = ANY($1::uuid[])', [ids]);
    },
  };
}
