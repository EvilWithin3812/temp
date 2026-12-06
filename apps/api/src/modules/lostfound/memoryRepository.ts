import { randomUUID } from 'node:crypto';
import type { LostFoundRepository } from './repository';
import type { LostItemRecord } from './types';

export function createMemoryLostFoundRepository(): LostFoundRepository {
  const rows = new Map<string, LostItemRecord>();
  const view = (r: LostItemRecord): LostItemRecord => ({ ...r });
  const newestFirst = (a: LostItemRecord, b: LostItemRecord) => b.createdAt.getTime() - a.createdAt.getTime();

  return {
    async insert(item) {
      const row: LostItemRecord = { ...item, id: randomUUID(), status: 'open', resolvedAt: null };
      rows.set(row.id, row);
      return view(row);
    },
    async endedAmong(ids, cutoff, postedBefore) {
      return ids.filter((id) => {
        const r = rows.get(id);
        if (!r) return false;
        return (r.status === 'resolved' && r.resolvedAt !== null && r.resolvedAt < cutoff) || r.createdAt < postedBefore;
      });
    },
    async findById(id) {
      const r = rows.get(id);
      return r ? view(r) : null;
    },
    async listBrowsable(postedSince, resolvedSince) {
      return [...rows.values()]
        .filter((r) =>
          r.status === 'open' ? r.createdAt > postedSince : r.resolvedAt !== null && r.resolvedAt > resolvedSince,
        )
        .map(view)
        .sort(newestFirst);
    },
    async listByPoster(posterAuthorId) {
      return [...rows.values()].filter((r) => r.posterAuthorId === posterAuthorId).map(view).sort(newestFirst);
    },
    async resolve(id, at) {
      const r = rows.get(id);
      if (!r || r.status !== 'open') return null;
      r.status = 'resolved';
      r.resolvedAt = at;
      return view(r);
    },
  };
}
