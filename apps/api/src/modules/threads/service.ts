import { z } from 'zod';
import type { CreateReplyInput, PublicAuthor, Reply, ReplySort } from '@circle/shared';
import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import type { AccountsService, PublicProfile } from '../accounts';
import type { Viewer } from '../auth';
import type { PostLookup, ThreadPost } from '../feed';
import type { NotificationSender } from '../notifications';
import type { StatsCounter } from '../stats';
import { transitionReply } from './replyState';
import type { ThreadsRepository } from './repository';
import type { ReplyRecord } from './types';

/**
 * Replies to feed posts, Instagram style (docs/TECH.md → Community feed, build step 2). Owned by
 * the threads module; it reads posts only through the feed's `PostLookup`.
 * - Reply to the post or to any reply; it sits flat under the first-level reply (`parentId`) and
 *   shows who it answers (`replyingTo`).
 * - Anonymous replies always show just "Anonymous", so no one can tell anonymous repliers apart or
 *   link one person's replies; the post's author is also marked OP. Staff and faculty always reply
 *   anonymously.
 * - The author deletes (published → removed): it disappears from the thread (no "deleted"
 *   placeholder); replies under it stay, in its place. An admin removes any reply the same way, with
 *   no viewer and no lookup of who wrote it (step 7).
 * - A new reply notifies the author of what it answers, and an upvote turned on notifies the
 *   reply's author, through the `NotificationSender` port (after the write; it never throws).
 * Rate limits are per account, in the routes (`accountRateLimit`).
 */
export interface ThreadsService {
  /**
   * 404 if the post is unknown or removed. First-level replies in `sort` order, each followed by its
   * replies, oldest first. Removed replies are left out; replies under a removed one keep its place.
   */
  list(viewer: Viewer, postId: string, sort: ReplySort): Promise<Reply[]>;
  /** 404 if the post is unknown or removed; 400 if `replyToId` isn't a reply of this post. */
  create(viewer: Viewer, postId: string, input: CreateReplyInput): Promise<Reply>;
  /** Author only (403); 404 if unknown, in another post or already removed. */
  remove(viewer: Viewer, postId: string, replyId: string): Promise<void>;
  /** Idempotent; 404 if unknown or in another post, 404 "This reply was deleted." if removed. */
  setUpvote(viewer: Viewer, postId: string, replyId: string, on: boolean): Promise<Reply>;
  /** Published replies per post, 0 for none (the feed's `ReplyCounts`). */
  countFor(postIds: readonly string[]): Promise<Map<string, number>>;
  /** Admin remove (the `admin:remove` command): published → removed. 404 if unknown or in another post; 409 if already removed. */
  adminRemove(postId: string, replyId: string): Promise<void>;
}

export interface ThreadsServiceDeps {
  repo: ThreadsRepository;
  posts: PostLookup;
  accounts: Pick<AccountsService, 'getPublicProfiles'>;
  notifications: NotificationSender;
  /** Admin page counters: replies and reply upvotes. */
  stats: StatsCounter;
  now: Clock;
}

const ANONYMOUS: PublicAuthor = { kind: 'anonymous' };
const uuid = z.uuid();

/** Oldest first, ties on id. */
const oldestFirst = (a: ReplyRecord, b: ReplyRecord) =>
  a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The flat thread: first-level replies in `sort` order, each followed by its replies oldest first. */
function orderThread(rows: ReplyRecord[], sort: ReplySort): ReplyRecord[] {
  const children = new Map<string, ReplyRecord[]>();
  for (const r of [...rows].sort(oldestFirst)) {
    if (r.parentId !== null) children.set(r.parentId, [...(children.get(r.parentId) ?? []), r]);
  }
  const firstLevel = rows
    .filter((r) => r.parentId === null)
    .sort(sort === 'top' ? (a, b) => b.upvotes - a.upvotes || oldestFirst(a, b) : (a, b) => oldestFirst(b, a));
  return firstLevel.flatMap((r) => [r, ...(children.get(r.id) ?? [])]);
}

export function createThreadsService({ repo, posts, accounts, notifications, stats, now }: ThreadsServiceDeps): ThreadsService {
  /** How everyone in the thread sees a reply's author. */
  function publicOf(r: ReplyRecord, op: ThreadPost, profiles: Map<string, PublicProfile>) {
    // On an anonymous post, a reply with the author's name is never marked OP: that would show
    // everyone who wrote the post.
    const isOp = r.authorId === op.authorId && (r.anonymous || !op.anonymous);
    const enrollment = r.anonymous ? null : profiles.get(r.authorId)?.enrollment;
    if (enrollment) return { author: { kind: 'enrollment', enrollment } satisfies PublicAuthor, isOp };
    return { author: ANONYMOUS, isOp };
  }

  /** `targets` must hold every reply that a row answers (`replyToId`). */
  async function toReplies(
    viewer: Viewer,
    op: ThreadPost,
    rows: ReplyRecord[],
    targets: Map<string, ReplyRecord>,
  ): Promise<Reply[]> {
    // Anonymous authors are never looked up, so nothing about them can leak into a response.
    const named = [...rows, ...targets.values()].filter((r) => !r.anonymous).map((r) => r.authorId);
    const [profiles, upvoted] = await Promise.all([
      named.length > 0 ? accounts.getPublicProfiles(named) : Promise.resolve(new Map<string, PublicProfile>()),
      repo.upvotedBy(viewer.authorId, rows.map((r) => r.id)),
    ]);
    return rows.map((r) => {
      const target = r.replyToId === null ? undefined : targets.get(r.replyToId);
      const deleted = r.status === 'removed';
      return {
        id: r.id,
        parentId: r.parentId,
        replyingTo: target ? publicOf(target, op, profiles) : null,
        text: deleted ? '' : r.text,
        createdAt: r.createdAt.toISOString(),
        ...publicOf(r, op, profiles),
        deleted,
        upvotes: r.upvotes,
        upvotedByMe: upvoted.has(r.id),
        isMine: r.authorId === viewer.authorId,
      };
    });
  }

  async function toReply(viewer: Viewer, op: ThreadPost, row: ReplyRecord): Promise<Reply> {
    const target = row.replyToId === null ? null : await repo.findById(row.replyToId);
    const [reply] = await toReplies(viewer, op, [row], new Map(target ? [[target.id, target]] : []));
    if (!reply) throw new Error('Reply mapping returned nothing');
    return reply;
  }

  async function mustFindPost(postId: string): Promise<ThreadPost> {
    const post = await posts.forThread(postId);
    if (!post) throw new AppError('not_found', 'Post not found');
    return post;
  }

  const replyNotFound = () => new AppError('not_found', 'Reply not found');

  async function mustFindPublishedReply(postId: string, replyId: string): Promise<ReplyRecord> {
    const row = await repo.findById(replyId);
    if (!row || row.postId !== postId || row.status !== 'published') throw replyNotFound();
    return row;
  }

  return {
    async list(viewer, postId, sort) {
      const op = await mustFindPost(postId);
      const rows = await repo.listForPost(postId);
      // Ordered with the removed ones so their replies keep the spot, then removed ones left out.
      // They stay targets, so a reply to one still shows who it answered.
      const shown = orderThread(rows, sort).filter((r) => r.status === 'published');
      return toReplies(viewer, op, shown, new Map(rows.map((r) => [r.id, r])));
    },

    async create(viewer, postId, input) {
      const op = await mustFindPost(postId);
      // Replying to a deleted reply is fine; it only has to be in this thread.
      const target = input.replyToId === null || !uuid.safeParse(input.replyToId).success ? null : await repo.findById(input.replyToId);
      if (input.replyToId !== null && (!target || target.postId !== postId)) {
        throw new AppError('invalid', 'replyToId: not a reply in this thread');
      }
      // Staff and faculty have no enrollment number to show, so they always reply anonymously.
      const anonymous = input.anonymous || viewer.kind !== 'student';
      const row = await repo.insert({
        postId,
        authorId: viewer.authorId,
        anonymous,
        // Stays flat: a reply to a reply sits under the same first-level reply.
        parentId: target ? (target.parentId ?? target.id) : null,
        replyToId: target ? target.id : null,
        text: input.text,
        createdAt: now(),
      });
      await stats.count('reply.created');
      // Never throws (see NotificationSender): the reply stands even if the bell misses it.
      await notifications.replyCreated({
        postId,
        replyId: row.id,
        replierAuthorId: viewer.authorId,
        postAuthorId: op.authorId,
        replyToAuthorId: target ? target.authorId : null,
      });
      return toReply(viewer, op, row);
    },

    async remove(viewer, postId, replyId) {
      await mustFindPost(postId);
      const row = await mustFindPublishedReply(postId, replyId);
      if (row.authorId !== viewer.authorId) throw new AppError('forbidden', 'Only the author can delete this reply');
      transitionReply(row.status, 'removed');
      if (!(await repo.remove(replyId, now()))) throw replyNotFound();
    },

    async setUpvote(viewer, postId, replyId, on) {
      const op = await mustFindPost(postId);
      const found = await repo.findById(replyId);
      if (!found || found.postId !== postId) throw replyNotFound();
      const result = found.status === 'published' ? await repo.setUpvote(replyId, viewer.authorId, on, now()) : null;
      if (!result) throw new AppError('not_found', 'This reply was deleted.');
      if (on && result.changed) {
        await stats.count('reply.upvoted');
        await notifications.upvoted({ target: 'reply', postId, replyId, authorId: result.reply.authorId, voterAuthorId: viewer.authorId });
      }
      return toReply(viewer, op, result.reply);
    },

    async countFor(postIds) {
      const counts = await repo.countPublished(postIds);
      return new Map(postIds.map((id) => [id, counts.get(id) ?? 0]));
    },

    async adminRemove(postId, replyId) {
      const row = await repo.findById(replyId);
      if (!row || row.postId !== postId) throw replyNotFound();
      transitionReply(row.status, 'removed');
      if (!(await repo.remove(replyId, now()))) throw replyNotFound();
    },
  };
}
