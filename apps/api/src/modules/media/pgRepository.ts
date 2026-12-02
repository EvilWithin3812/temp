import type { MediaPurpose } from '@circle/shared';
import type { Db } from '../../db/transaction';
import type { MediaStatus } from './mediaState';
import type { MediaRepository } from './repository';
import type { LinkedMedia, MediaKind, MediaRecord } from './types';

interface MediaRow {
  id: string;
  author_id: string;
  kind: MediaKind;
  purpose: MediaPurpose;
  status: MediaStatus;
  bytes: number;
  width: number | null;
  height: number | null;
  duration_sec: number | null;
  created_at: Date;
  ready_at: Date | null;
  attached_at: Date | null;
}

const COLUMNS =
  'id, author_id, kind, purpose, status, bytes, width, height, duration_sec, created_at, ready_at, attached_at';

function toRecord(r: MediaRow): MediaRecord {
  return {
    id: r.id,
    authorId: r.author_id,
    kind: r.kind,
    purpose: r.purpose,
    status: r.status,
    bytes: r.bytes,
    width: r.width,
    height: r.height,
    durationSec: r.duration_sec,
    createdAt: r.created_at,
    readyAt: r.ready_at,
    attachedAt: r.attached_at,
  };
}

/** The link table per purpose, and its owner column. Fixed strings, never input. */
const LINKS: Record<MediaPurpose, { table: string; owner: string }> = {
  post: { table: 'content.post_media', owner: 'post_id' },
  listing: { table: 'content.listing_photos', owner: 'listing_id' },
  lost: { table: 'content.lost_photos', owner: 'item_id' },
};

/** Connected as `circle_content`. `attach` joins the caller's unit of work (a post or listing and its media). */
export function createPgMediaRepository(db: Db): MediaRepository {
  return {
    async insert(m) {
      const { rows } = await db.query<MediaRow>(
        `INSERT INTO content.media (id, author_id, kind, purpose, bytes, created_at) VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING ${COLUMNS}`,
        [m.id, m.authorId, m.kind, m.purpose, m.bytes, m.createdAt],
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
    async deleteUnattachedBefore(before) {
      const { rows } = await db.query<{ id: string; kind: MediaKind; status: 'requested' | 'ready' }>(
        `DELETE FROM content.media WHERE status IN ('requested', 'ready') AND created_at < $1 RETURNING id, kind, status`,
        [before],
      );
      return rows;
    },
    async markReady(id, { width, height, durationSec }, at) {
      const { rows } = await db.query<MediaRow>(
        `UPDATE content.media SET status = 'ready', width = $2, height = $3, duration_sec = $4, ready_at = $5
         WHERE id = $1 AND status = 'requested' RETURNING ${COLUMNS}`,
        [id, width, height, durationSec, at],
      );
      return rows[0] ? toRecord(rows[0]) : null;
    },
    async attach(authorId, owner, items, at) {
      const { table, owner: ownerColumn } = LINKS[owner.purpose];
      const ids = items.map((i) => i.id);
      return db.transaction(async (client) => {
        // Lock the rows, then check every one; a concurrent attach of the same id waits and then fails.
        const { rows } = await client.query<{ id: string; kind: MediaKind }>(
          `SELECT id, kind FROM content.media
           WHERE id = ANY($1::uuid[]) AND author_id = $2 AND purpose = $3 AND status = 'ready'
           FOR UPDATE`,
          [ids, authorId, owner.purpose],
        );
        const kinds = new Map(rows.map((r) => [r.id, r.kind]));
        if (new Set(ids).size !== ids.length || !items.every((i) => kinds.get(i.id) === i.kind)) return false;
        await client.query(`UPDATE content.media SET status = 'attached', attached_at = $2 WHERE id = ANY($1::uuid[])`, [
          ids,
          at,
        ]);
        await client.query(
          `INSERT INTO ${table} (${ownerColumn}, media_id, position)
           SELECT $1, m.id, m.position - 1 FROM unnest($2::uuid[]) WITH ORDINALITY AS m (id, position)`,
          [owner.id, ids],
        );
        return true;
      });
    },
    async linksFor(purpose, ownerIds) {
      if (ownerIds.length === 0) return new Map();
      const { table, owner } = LINKS[purpose];
      const { rows } = await db.query<{ owner_id: string; id: string; kind: MediaKind; duration_sec: number | null }>(
        `SELECT l.${owner} AS owner_id, m.id, m.kind, m.duration_sec
         FROM ${table} l JOIN content.media m ON m.id = l.media_id
         WHERE l.${owner} = ANY($1::uuid[]) ORDER BY l.${owner}, l.position`,
        [ownerIds],
      );
      const out = new Map<string, LinkedMedia[]>();
      for (const r of rows) {
        out.set(r.owner_id, [...(out.get(r.owner_id) ?? []), { id: r.id, kind: r.kind, durationSec: r.duration_sec }]);
      }
      return out;
    },
    async deleteMany(ids) {
      if (ids.length === 0) return;
      // Links go with them (ON DELETE CASCADE).
      await db.query('DELETE FROM content.media WHERE id = ANY($1::uuid[])', [ids]);
    },
  };
}
