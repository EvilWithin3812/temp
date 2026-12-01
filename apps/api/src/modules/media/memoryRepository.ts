import type { MediaPurpose } from '@circle/shared';
import type { MediaRepository } from './repository';
import type { MediaRecord } from './types';

export function createMemoryMediaRepository(): MediaRepository {
  const rows = new Map<string, MediaRecord>();
  /** `${purpose}:${ownerId}` → media ids in order */
  const links = new Map<string, string[]>();
  const linkKey = (purpose: MediaPurpose, ownerId: string) => `${purpose}:${ownerId}`;
  const copy = (r: MediaRecord): MediaRecord => ({ ...r });

  return {
    async insert(media) {
      if (rows.has(media.id)) throw new Error('Duplicate media id');
      const row: MediaRecord = { ...media, status: 'requested', width: null, height: null, readyAt: null, attachedAt: null };
      rows.set(row.id, row);
      return copy(row);
    },
    async findById(id) {
      const r = rows.get(id);
      return r ? copy(r) : null;
    },
    async findByIds(ids) {
      return ids.flatMap((id) => {
        const r = rows.get(id);
        return r ? [copy(r)] : [];
      });
    },
    async deleteRequestedBefore(before) {
      const stale = [...rows.values()].filter((r) => r.status === 'requested' && r.createdAt < before).map((r) => r.id);
      for (const id of stale) rows.delete(id);
      return stale;
    },
    async markReady(id, { width, height }, at) {
      const r = rows.get(id);
      if (!r || r.status !== 'requested') return null;
      Object.assign(r, { status: 'ready', width, height, readyAt: at });
      return copy(r);
    },
    async attach(authorId, owner, mediaIds, at) {
      const all = mediaIds.map((id) => rows.get(id));
      const ok =
        new Set(mediaIds).size === mediaIds.length &&
        all.every((r) => r && r.status === 'ready' && r.authorId === authorId && r.purpose === owner.purpose);
      if (!ok) return false;
      for (const r of all) Object.assign(r!, { status: 'attached', attachedAt: at });
      links.set(linkKey(owner.purpose, owner.id), [...(links.get(linkKey(owner.purpose, owner.id)) ?? []), ...mediaIds]);
      return true;
    },
    async idsFor(purpose, ownerIds) {
      const out = new Map<string, string[]>();
      for (const ownerId of ownerIds) {
        const ids = links.get(linkKey(purpose, ownerId))?.filter((id) => rows.has(id));
        if (ids?.length) out.set(ownerId, ids);
      }
      return out;
    },
    async deleteMany(ids) {
      for (const id of ids) rows.delete(id);
    },
  };
}
