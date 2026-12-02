import type { Queryable } from '../../db/transaction';
import type { MediaService } from '../media';

/**
 * One-off move of Lost & Found photos from Postgres (`content.lost_item_photos`, bytea, migration
 * 005) into the media module (`npm run lost:move-photos`, docs/TECH.md decision 32). Owned by the
 * lostfound module. The old rows are never deleted here (circle_content has no DELETE on them);
 * a later migration drops the table once every database has been moved.
 */

/** An old photo row, without its bytes (read one at a time, so a big table never sits in memory). */
export interface LegacyLostPhoto {
  itemId: string;
  /** The item's poster: the moved photo is theirs. Never printed. */
  posterAuthorId: string;
  uploadedAt: Date;
}

export interface LegacyLostPhotoSource {
  /** Every old photo, oldest first. */
  list(): Promise<LegacyLostPhoto[]>;
  /** The stored JPEG, or null if the row is gone. */
  bytesOf(itemId: string): Promise<Buffer | null>;
}

/** Connected as `circle_content` (SELECT only on the old table). */
export function createPgLegacyLostPhotoSource(pool: Queryable): LegacyLostPhotoSource {
  return {
    async list() {
      const { rows } = await pool.query<{ item_id: string; poster_author_id: string; uploaded_at: Date }>(
        `SELECT p.item_id, i.poster_author_id, p.uploaded_at
         FROM content.lost_item_photos p JOIN content.lost_items i ON i.id = p.item_id
         ORDER BY p.uploaded_at, p.item_id`,
      );
      return rows.map((r) => ({ itemId: r.item_id, posterAuthorId: r.poster_author_id, uploadedAt: r.uploaded_at }));
    },
    async bytesOf(itemId) {
      const { rows } = await pool.query<{ bytes: Buffer }>('SELECT bytes FROM content.lost_item_photos WHERE item_id = $1', [
        itemId,
      ]);
      return rows[0]?.bytes ?? null;
    },
  };
}

export interface LegacyMoveResult {
  moved: number;
  /** Items that already have a `lost` photo in media (an earlier run, or one posted since). */
  alreadyMoved: number;
  /** Item ids (never author ids) whose photo couldn't be moved, and why. */
  failed: { itemId: string; reason: string }[];
}

/**
 * Copies each old photo into media (checked and cleaned like any upload, stored at
 * `media/<id>.jpg`, attached to its item) unless the item already has one. Idempotent: re-running
 * skips moved items. A bad photo is reported and skipped; the rest still move.
 */
export async function moveLegacyLostPhotos(deps: {
  source: LegacyLostPhotoSource;
  media: Pick<MediaService, 'urlsFor' | 'importPhoto'>;
}): Promise<LegacyMoveResult> {
  const { source, media } = deps;
  const legacy = await source.list();
  const done = await media.urlsFor('lost', legacy.map((p) => p.itemId));
  const result: LegacyMoveResult = { moved: 0, alreadyMoved: 0, failed: [] };
  for (const photo of legacy) {
    if (done.get(photo.itemId)?.length) {
      result.alreadyMoved++;
      continue;
    }
    try {
      const jpeg = await source.bytesOf(photo.itemId);
      if (!jpeg) throw new Error('The old photo is gone');
      await media.importPhoto(photo.posterAuthorId, { purpose: 'lost', id: photo.itemId }, jpeg, photo.uploadedAt);
      result.moved++;
    } catch (err) {
      result.failed.push({ itemId: photo.itemId, reason: err instanceof Error ? err.message : String(err) });
    }
  }
  return result;
}

/** The summary line the CLI prints: counts and failed item ids only. */
export function describeLegacyMove(r: LegacyMoveResult): string {
  const lines = [`Moved ${r.moved}, already moved ${r.alreadyMoved}, failed ${r.failed.length}.`];
  for (const f of r.failed) lines.push(`  item ${f.itemId}: ${f.reason}`);
  return lines.join('\n');
}
