import { randomUUID } from 'node:crypto';
import type { FeedRepository } from './repository';
import type { FeedFilter, FeedPosition, PostRecord } from './types';

/** Key comparison like Postgres: (key desc, id desc). Negative when `a` comes first. */
function compareFeed(sort: FeedFilter['sort'], a: PostRecord, b: PostRecord): number {
  const key = sort === 'hot' ? b.hotScore - a.hotScore : b.createdAt.getTime() - a.createdAt.getTime();
  if (key !== 0) return key;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** True when `r` comes strictly after `p` in the feed order. */
function isAfter(r: PostRecord, p: FeedPosition): boolean {
  const [rKey, pKey] = p.sort === 'hot' ? [r.hotScore, p.score] : [r.createdAt.getTime(), p.createdAt.getTime()];
  return rKey < pKey || (rKey === pKey && r.id < p.id);
}

export function createMemoryFeedRepository(): FeedRepository {
  const posts = new Map<string, PostRecord>();
  /** `${postId}:${authorId}` */
  const upvotes = new Set<string>();
  /** `${authorId}:${postId}` → saved at */
  const saves = new Map<string, Date>();
  const copy = (r: PostRecord): PostRecord => ({ ...r });

  return {
    async insert(p) {
      const row: PostRecord = { ...p, id: randomUUID(), status: 'published', upvotes: 0, removedAt: null };
      posts.set(row.id, row);
      return copy(row);
    },
    async findById(id) {
      const r = posts.get(id);
      return r ? copy(r) : null;
    },
    async listFeed(f) {
      const q = f.q?.toLowerCase();
      return [...posts.values()]
        .filter(
          (r) =>
            r.status === 'published' &&
            (!f.flair || r.flair === f.flair) &&
            (!q || r.text.toLowerCase().includes(q)) &&
            (!f.after || isAfter(r, f.after)),
        )
        .sort((a, b) => compareFeed(f.sort, a, b))
        .slice(0, f.limit)
        .map(copy);
    },
    async listByAuthor(authorId, limit) {
      return [...posts.values()]
        .filter((r) => r.authorId === authorId && r.status === 'published')
        .sort((a, b) => compareFeed('new', a, b))
        .slice(0, limit)
        .map(copy);
    },
    async countPublishedSince(since, flair) {
      return [...posts.values()].filter(
        (r) => r.status === 'published' && r.createdAt.getTime() > since.getTime() && (!flair || r.flair === flair),
      ).length;
    },
    async publishedIdsByAuthor(authorId) {
      return [...posts.values()].filter((r) => r.authorId === authorId && r.status === 'published').map((r) => r.id);
    },
    async publishedTexts(ids) {
      const out = new Map<string, string>();
      for (const id of ids) {
        const r = posts.get(id);
        if (r && r.status === 'published') out.set(id, r.text);
      }
      return out;
    },
    async listSaved(authorId, limit) {
      return [...saves.entries()]
        .filter(([key]) => key.startsWith(`${authorId}:`))
        .sort(([, a], [, b]) => b.getTime() - a.getTime())
        .map(([key]) => posts.get(key.slice(authorId.length + 1)))
        .filter((r): r is PostRecord => r !== undefined && r.status === 'published')
        .slice(0, limit)
        .map(copy);
    },
    async remove(id, at) {
      const r = posts.get(id);
      if (!r || r.status !== 'published') return null;
      r.status = 'removed';
      r.removedAt = at;
      return copy(r);
    },
    async setUpvote(postId, authorId, on, _at, rescore) {
      const r = posts.get(postId);
      if (!r || r.status !== 'published') return null;
      const key = `${postId}:${authorId}`;
      const changed = on !== upvotes.has(key);
      if (changed) {
        if (on) upvotes.add(key);
        else upvotes.delete(key);
        r.upvotes += on ? 1 : -1;
        r.hotScore = rescore(r.upvotes, r.createdAt);
      }
      return { post: copy(r), changed };
    },
    async setSave(postId, authorId, on, at) {
      const key = `${authorId}:${postId}`;
      if (!on) return saves.delete(key);
      if (saves.has(key)) return false;
      saves.set(key, at);
      return true;
    },
    async marksOf(authorId, postIds) {
      return {
        upvoted: new Set(postIds.filter((id) => upvotes.has(`${id}:${authorId}`))),
        saved: new Set(postIds.filter((id) => saves.has(`${authorId}:${id}`))),
      };
    },
  };
}
