import { randomUUID } from 'node:crypto';
import type { ThreadsRepository } from './repository';
import type { ReplyRecord } from './types';

type StoredReply = Omit<ReplyRecord, 'label'>;

export function createMemoryThreadsRepository(): ThreadsRepository {
  const replies = new Map<string, StoredReply>();
  /** `${replyId}:${authorId}` */
  const upvotes = new Set<string>();
  /** `${postId}:${authorId}` → Anon N */
  const labels = new Map<string, number>();
  const view = (r: StoredReply): ReplyRecord => ({ ...r, label: labels.get(`${r.postId}:${r.authorId}`) ?? null });

  return {
    async insert(n, { withLabel }) {
      const key = `${n.postId}:${n.authorId}`;
      if (withLabel && !labels.has(key)) {
        const taken = [...labels.keys()].filter((k) => k.startsWith(`${n.postId}:`)).length;
        labels.set(key, taken + 1);
      }
      const row: StoredReply = { ...n, id: randomUUID(), status: 'published', upvotes: 0, removedAt: null };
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
      if (on !== upvotes.has(key)) {
        if (on) upvotes.add(key);
        else upvotes.delete(key);
        r.upvotes += on ? 1 : -1;
      }
      return view(r);
    },
    async upvotedBy(authorId, replyIds) {
      return new Set(replyIds.filter((id) => upvotes.has(`${id}:${authorId}`)));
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
