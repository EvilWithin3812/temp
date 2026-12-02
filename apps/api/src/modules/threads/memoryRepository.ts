import { randomUUID } from 'node:crypto';
import type { ThreadsRepository } from './repository';
import type { ReplyRecord } from './types';

export function createMemoryThreadsRepository(): ThreadsRepository {
  const replies = new Map<string, ReplyRecord>();
  /** `${replyId}:${authorId}` */
  const upvotes = new Set<string>();
  /** A copy, like a fresh row from Postgres. */
  const view = (r: ReplyRecord): ReplyRecord => ({ ...r });

  return {
    async insert(n) {
      const row: ReplyRecord = { ...n, id: randomUUID(), status: 'published', upvotes: 0, removedAt: null };
      replies.set(row.id, row);
      return view(row);
    },
    async findById(id) {
      const r = replies.get(id);
      return r ? view(r) : null;
    },
    async listForPost(postId) {
      return [...replies.values()].filter((r) => r.postId === postId).map(view);
    },
    async remove(id, at) {
      const r = replies.get(id);
      if (!r || r.status !== 'published') return null;
      r.status = 'removed';
      r.removedAt = at;
      return view(r);
    },
    async setUpvote(replyId, authorId, on) {
      const r = replies.get(replyId);
      if (!r || r.status !== 'published') return null;
      const key = `${replyId}:${authorId}`;
      const changed = on !== upvotes.has(key);
      if (changed) {
        if (on) upvotes.add(key);
        else upvotes.delete(key);
        r.upvotes += on ? 1 : -1;
      }
      return { reply: view(r), changed };
    },
    async upvotedBy(authorId, replyIds) {
      return new Set(replyIds.filter((id) => upvotes.has(`${id}:${authorId}`)));
    },
    async publishedTexts(replyIds) {
      const out = new Map<string, string>();
      for (const id of replyIds) {
        const r = replies.get(id);
        if (r && r.status === 'published') out.set(id, r.text);
      }
      return out;
    },
    async countPublished(postIds) {
      const wanted = new Set(postIds);
      const out = new Map<string, number>();
      for (const r of replies.values()) {
        if (r.status === 'published' && wanted.has(r.postId)) out.set(r.postId, (out.get(r.postId) ?? 0) + 1);
      }
      return out;
    },
  };
}
