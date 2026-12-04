import type { Queryable } from '../../db/transaction';
import type { ListingStatus } from './listingState';
import type { MarketRepository } from './repository';
import type { ListingRecord } from './types';

interface ListingRow {
  id: string;
  seller_author_id: string;
  title: string;
  price_paise: number;
  category: ListingRecord['category'];
  condition: ListingRecord['condition'];
  details: string | null;
  photo_labels: string[];
  status: ListingStatus;
  created_at: Date;
  sold_at: Date | null;
}

const COLUMNS =
  'id, seller_author_id, title, price_paise, category, condition, details, photo_labels, status, created_at, sold_at';

function toRecord(r: ListingRow): ListingRecord {
  return {
    id: r.id,
    sellerAuthorId: r.seller_author_id,
    title: r.title,
    pricePaise: r.price_paise,
    category: r.category,
    condition: r.condition,
    details: r.details,
    photoLabels: r.photo_labels,
    status: r.status,
    createdAt: r.created_at,
    soldAt: r.sold_at,
  };
}

/** Connected as `circle_content`. On a `Db`, `insert` joins the caller's unit of work (a listing and its photos). */
export function createPgMarketRepository(pool: Queryable): MarketRepository {
  return {
    async insert(l) {
      const { rows } = await pool.query<ListingRow>(
        `INSERT INTO content.listings (seller_author_id, title, price_paise, category, condition, details, photo_labels, status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8)
         RETURNING ${COLUMNS}`,
        [l.sellerAuthorId, l.title, l.pricePaise, l.category, l.condition, l.details, l.photoLabels, l.createdAt],
      );
      const row = rows[0];
      if (!row) throw new Error('Listing insert returned no row');
      return toRecord(row);
    },
    async soldBefore(ids, cutoff) {
      if (ids.length === 0) return [];
      const { rows } = await pool.query<{ id: string }>(
        "SELECT id FROM content.listings WHERE id = ANY($1::uuid[]) AND status = 'sold' AND sold_at < $2",
        [ids, cutoff],
      );
      return rows.map((r) => r.id);
    },
    async findById(id) {
      const { rows } = await pool.query<ListingRow>(`SELECT ${COLUMNS} FROM content.listings WHERE id = $1`, [id]);
      return rows[0] ? toRecord(rows[0]) : null;
    },
    async listBySeller(sellerAuthorId) {
      const { rows } = await pool.query<ListingRow>(
        `SELECT ${COLUMNS} FROM content.listings WHERE seller_author_id = $1 ORDER BY created_at DESC, id`,
        [sellerAuthorId],
      );
      return rows.map(toRecord);
    },
    async listBrowsable(soldSince) {
      const { rows } = await pool.query<ListingRow>(
        `SELECT ${COLUMNS} FROM content.listings
         WHERE status = 'active' OR (status = 'sold' AND sold_at > $1)
         ORDER BY created_at DESC, id`,
        [soldSince],
      );
      return rows.map(toRecord);
    },
    async updateStatus(id, from, to, soldAt) {
      const { rows } = await pool.query<ListingRow>(
        `UPDATE content.listings SET status = $3, sold_at = $4
         WHERE id = $1 AND status = $2
         RETURNING ${COLUMNS}`,
        [id, from, to, soldAt],
      );
      return rows[0] ? toRecord(rows[0]) : null;
    },
  };
}
