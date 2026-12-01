import { z } from 'zod';
import {
  FEED_PAGE_SIZE,
  hotScore,
  MY_LISTS_MAX,
  type CreatePostInput,
  type FeedPage,
  type FeedQueryInput,
  type FeedSort,
  type Post,
  type PublicAuthor,
} from '@circle/shared';
import type { Clock } from '../../clock';
import type { UnitOfWork } from '../../db/transaction';
import { AppError } from '../../http/errors';
import type { AccountsService } from '../accounts';
import type { Viewer } from '../auth';
import { transitionPost } from './postState';
import type { FeedRepository } from './repository';
import type { FeedPosition, PostPolls, PostRecord, ReplyCounts } from './types';

/**
 * Community feed posts (docs/TECH.md → Community feed, build steps 1–3). Owned by the feed module.
 * - Anyone signed in posts text with one flair, anonymously or with their enrollment number
 *   (staff and faculty: always anonymous), optionally with a poll (created with the post in one
 *   unit of work; votes go to the polls module). Photos come in a later step.
 * - Reply counts come from the threads module, poll views from the polls module (ports).
 * - Hot and New orders, 20 per page, keyset cursors; flair and text filters.
 * - Upvotes and saves are idempotent on/off; the author deletes (published → removed).
 * Rate limits are per account, in the routes (`accountRateLimit`).
 */
export interface FeedService {
  /** One page of published posts; `nextCursor` is null on the last page. 400 for a bad cursor. */
  list(viewer: Viewer, query: FeedQueryInput): Promise<FeedPage>;
  /** 404 if unknown or removed. */
  get(viewer: Viewer, postId: string): Promise<Post>;
  /** With `pollOptions`, the post and its poll (open `pollDays`, default 1) are created together. */
  create(viewer: Viewer, input: CreatePostInput): Promise<Post>;
  /** One final vote (see PostPolls); 404 if the post is unknown or removed. Returns the post with its poll. */
  vote(viewer: Viewer, postId: string, optionId: string): Promise<Post>;
  /** Author only (403); published → removed (404 if unknown or already removed). */
  remove(viewer: Viewer, postId: string): Promise<void>;
  /** Idempotent; 404 if unknown or removed. */
  setUpvote(viewer: Viewer, postId: string, on: boolean): Promise<Post>;
  /** Idempotent; 404 if unknown or removed (unsaving still drops the save first). */
  setSaved(viewer: Viewer, postId: string, on: boolean): Promise<Post>;
  /** My saved published posts, most recently saved first (max MY_LISTS_MAX). */
  saved(viewer: Viewer): Promise<Post[]>;
  /** My published posts, newest first (max MY_LISTS_MAX). */
  mine(viewer: Viewer): Promise<Post[]>;
}

export interface FeedServiceDeps {
  repo: FeedRepository;
  accounts: Pick<AccountsService, 'getPublicProfiles'>;
  replies: ReplyCounts;
  polls: PostPolls;
  /** Makes a post and its poll one all-or-nothing write. */
  transaction: UnitOfWork;
  now: Clock;
}

const ANONYMOUS: PublicAuthor = { kind: 'anonymous' };

/** The cursor is opaque to clients: base64url JSON of the last post's [sort key, id]. */
const cursorShape = z.tuple([z.union([z.number(), z.string()]), z.uuid()]);

function encodeCursor(sort: FeedSort, last: PostRecord): string {
  const key = sort === 'hot' ? last.hotScore : last.createdAt.toISOString();
  return Buffer.from(JSON.stringify([key, last.id])).toString('base64url');
}

function decodeCursor(sort: FeedSort, cursor: string): FeedPosition {
  const bad = () => new AppError('invalid', 'cursor: not a valid cursor');
  let parsed: z.infer<typeof cursorShape>;
  try {
    parsed = cursorShape.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw bad();
  }
  const [key, id] = parsed;
  if (sort === 'hot') {
    if (typeof key !== 'number' || !Number.isFinite(key)) throw bad();
    return { sort, score: key, id };
  }
  const createdAt = typeof key === 'string' ? new Date(key) : null;
  if (!createdAt || Number.isNaN(createdAt.getTime())) throw bad();
  return { sort, createdAt, id };
}

export function createFeedService({ repo, accounts, replies, polls, transaction, now }: FeedServiceDeps): FeedService {
  async function toPosts(viewer: Viewer, rows: PostRecord[]): Promise<Post[]> {
    // Anonymous authors are never looked up, so nothing about them can leak into a response.
    const named = rows.filter((r) => !r.anonymous).map((r) => r.authorId);
    const ids = rows.map((r) => r.id);
    const [profiles, marks, replyCounts, pollViews] = await Promise.all([
      named.length > 0 ? accounts.getPublicProfiles(named) : Promise.resolve(new Map()),
      repo.marksOf(viewer.authorId, ids),
      replies.countFor(ids),
      polls.viewsFor(viewer, ids),
    ]);
    return rows.map((r) => {
      const enrollment = r.anonymous ? null : profiles.get(r.authorId)?.enrollment;
      const poll = pollViews.get(r.id);
      return {
        id: r.id,
        flair: r.flair,
        text: r.text,
        createdAt: r.createdAt.toISOString(),
        author: enrollment ? { kind: 'enrollment', enrollment } : ANONYMOUS,
        ...(poll ? { poll } : {}),
        replyCount: replyCounts.get(r.id) ?? 0,
        upvotes: r.upvotes,
        upvotedByMe: marks.upvoted.has(r.id),
        savedByMe: marks.saved.has(r.id),
        isMine: r.authorId === viewer.authorId,
      };
    });
  }

  async function toPost(viewer: Viewer, row: PostRecord): Promise<Post> {
    const [p] = await toPosts(viewer, [row]);
    if (!p) throw new Error('Post mapping returned nothing');
    return p;
  }

  const notFound = () => new AppError('not_found', 'Post not found');

  async function mustFindPublished(postId: string): Promise<PostRecord> {
    const row = await repo.findById(postId);
    if (!row || row.status !== 'published') throw notFound();
    return row;
  }

  return {
    async list(viewer, query) {
      const q = query.q?.trim();
      const rows = await repo.listFeed({
        sort: query.sort,
        flair: query.flair,
        q: q ? q : undefined,
        after: query.cursor ? decodeCursor(query.sort, query.cursor) : undefined,
        limit: FEED_PAGE_SIZE + 1,
      });
      const page = rows.slice(0, FEED_PAGE_SIZE);
      const last = page[page.length - 1];
      return {
        posts: await toPosts(viewer, page),
        nextCursor: rows.length > FEED_PAGE_SIZE && last ? encodeCursor(query.sort, last) : null,
      };
    },

    async get(viewer, postId) {
      return toPost(viewer, await mustFindPublished(postId));
    },

    async create(viewer, input) {
      if (input.imageLabel !== undefined) throw new AppError('invalid', 'Photos come in a later step.');
      const createdAt = now();
      const { pollOptions } = input;
      // All or nothing: a failed poll insert rolls the post back too.
      const row = await transaction.run(async () => {
        const inserted = await repo.insert({
          authorId: viewer.authorId,
          // Staff and faculty have no enrollment number to show, so they always post anonymously.
          anonymous: input.anonymous || viewer.kind !== 'student',
          flair: input.flair,
          text: input.text,
          hotScore: hotScore(0, createdAt),
          createdAt,
        });
        if (pollOptions) await polls.create(inserted.id, { options: pollOptions, days: input.pollDays ?? 1, createdAt });
        return inserted;
      });
      return toPost(viewer, row);
    },

    async vote(viewer, postId, optionId) {
      await mustFindPublished(postId);
      await polls.vote(viewer, postId, optionId);
      return toPost(viewer, await mustFindPublished(postId));
    },

    async remove(viewer, postId) {
      const row = await mustFindPublished(postId);
      if (row.authorId !== viewer.authorId) throw new AppError('forbidden', 'Only the author can delete this post');
      transitionPost(row.status, 'removed');
      if (!(await repo.remove(postId, now()))) throw notFound();
    },

    async setUpvote(viewer, postId, on) {
      const row = await repo.setUpvote(postId, viewer.authorId, on, now(), hotScore);
      if (!row) throw notFound();
      return toPost(viewer, row);
    },

    async setSaved(viewer, postId, on) {
      if (on) await mustFindPublished(postId);
      await repo.setSave(postId, viewer.authorId, on, now());
      return toPost(viewer, await mustFindPublished(postId));
    },

    async saved(viewer) {
      return toPosts(viewer, await repo.listSaved(viewer.authorId, MY_LISTS_MAX));
    },

    async mine(viewer) {
      return toPosts(viewer, await repo.listByAuthor(viewer.authorId, MY_LISTS_MAX));
    },
  };
}
