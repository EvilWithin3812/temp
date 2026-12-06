import { randomUUID } from 'node:crypto';
import type { MarketRepository } from './repository';
import type { ListingRecord } from './types';

export function createMemoryMarketRepository(): MarketRepository {
  const rows = new Map<string, ListingRecord>();
  const copy = (r: ListingRecord): ListingRecord => ({ ...r, photoLabels: [...r.photoLabels] });
  const newestFirst = (a: ListingRecord, b: ListingRecord) => b.createdAt.getTime() - a.createdAt.getTime();

  return {
    async insert(listing) {
      const row: ListingRecord = { ...listing, photoLabels: [...listing.photoLabels], id: randomUUID(), status: 'active', soldAt: null };
      rows.set(row.id, row);
      return copy(row);
    },
    async soldBefore(ids, cutoff) {
      return ids.filter((id) => {
        const r = rows.get(id);
        return r !== undefined && r.status === 'sold' && r.soldAt !== null && r.soldAt < cutoff;
      });
    },
    async findById(id) {
      const r = rows.get(id);
      return r ? copy(r) : null;
    },
    async listBySeller(sellerAuthorId) {
      return [...rows.values()].filter((r) => r.sellerAuthorId === sellerAuthorId).sort(newestFirst).map(copy);
    },
    async listBrowsable(soldSince) {
      return [...rows.values()]
        .filter((r) => r.status === 'active' || (r.status === 'sold' && r.soldAt !== null && r.soldAt > soldSince))
        .sort(newestFirst)
        .map(copy);
    },
    async updateStatus(id, from, to, soldAt) {
      const r = rows.get(id);
      if (!r || r.status !== from) return null;
      r.status = to;
      r.soldAt = soldAt;
      return copy(r);
    },
  };
}
