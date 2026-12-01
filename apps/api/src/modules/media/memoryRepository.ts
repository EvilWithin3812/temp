import type { MediaPurpose } from '@circle/shared';
import type { MediaRepository } from './repository';
import type { LinkedMedia, MediaRecord } from './types';

export function createMemoryMediaRepository(): MediaRepository {
  const rows = new Map<string, MediaRecord>();
  /** `${purpose}:${ownerId}` → media ids in order */
  const links = new Map<string, string[]>();
  const linkKey = (purpose: MediaPurpose, ownerId: string) => `${purpose}:${ownerId}`;
  const copy = (r: MediaRecord): MediaRecord => ({ ...r });

  return {
    async insert(media) {
      if (rows.has(media.id)) throw new Error('Duplicate media id');
      if (media.kind === 'video' && media.purpose !== 'post') throw new Error('Videos are for posts only');
      const row: MediaRecord = {
        ...media,
        status: 'requested',
        width: null,
        height: null,
        durationSec: null,
        readyAt: null,
        attachedAt: null,
      };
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
    async deleteUnattachedBefore(before) {
      const stale = [...rows.values()].filter((r) => r.status !== 'attached' && r.createdAt < before);
      for (const r of stale) rows.delete(r.id);
      return stale.map((r) => ({ id: r.id, kind: r.kind, status: r.status as 'requested' | 'ready' }));
    },
    async markReady(id, { width, height, durationSec }, at) {
      const r = rows.get(id);
      if (!r || r.status !== 'requested') return null;
      if ((r.kind === 'video') !== (durationSec !== null)) throw new Error('Videos, and only videos, have a duration');
      Object.assign(r, { status: 'ready', width, height, durationSec, readyAt: at });
      return copy(r);
    },
    async attach(authorId, owner, items, at) {
      const ids = items.map((i) => i.id);
      const all = items.map((i) => ({ want: i, row: rows.get(i.id) }));
      const ok =
        new Set(ids).size === ids.length &&
        all.every(
          ({ want, row }) =>
            row &&
            row.status === 'ready' &&
            row.kind === want.kind &&
            row.authorId === authorId &&
            row.purpose === owner.purpose,
        );
      if (!ok) return false;
      for (const { row } of all) Object.assign(row!, { status: 'attached', attachedAt: at });
      links.set(linkKey(owner.purpose, owner.id), [...(links.get(linkKey(owner.purpose, owner.id)) ?? []), ...ids]);
      return true;
    },
    async linksFor(purpose, ownerIds) {
      const out = new Map<string, LinkedMedia[]>();
      for (const ownerId of ownerIds) {
        const linked = (links.get(linkKey(purpose, ownerId)) ?? []).flatMap((id): LinkedMedia[] => {
          const r = rows.get(id);
          return r ? [{ id: r.id, kind: r.kind, durationSec: r.durationSec }] : [];
        });
        if (linked.length) out.set(ownerId, linked);
      }
      return out;
    },
    async deleteMany(ids) {
      for (const id of ids) rows.delete(id);
    },
  };
}
