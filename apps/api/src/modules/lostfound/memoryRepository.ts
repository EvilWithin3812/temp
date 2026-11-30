import { randomUUID } from 'node:crypto';
import type { LostFoundRepository } from './repository';
import type { LostItemRecord } from './types';

export function createMemoryLostFoundRepository(): LostFoundRepository {
  const rows = new Map<string, Omit<LostItemRecord, 'hasPhoto'>>();
  const photos = new Map<string, Buffer>();
  const view = (r: Omit<LostItemRecord, 'hasPhoto'>): LostItemRecord => ({ ...r, hasPhoto: photos.has(r.id) });
  const newestFirst = (a: LostItemRecord, b: LostItemRecord) => b.createdAt.getTime() - a.createdAt.getTime();

  return {
    async insert(item) {
      const row = { ...item, id: randomUUID(), status: 'open' as const, resolvedAt: null };
      rows.set(row.id, row);
      return view(row);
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
    async putPhoto(itemId, jpeg) {
      photos.set(itemId, Buffer.from(jpeg));
    },
    async getPhoto(itemId) {
      const p = photos.get(itemId);
      return p ? Buffer.from(p) : null;
    },
  };
}
