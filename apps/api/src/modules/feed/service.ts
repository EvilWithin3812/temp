import { z } from 'zod';
import {
  FEED_PAGE_SIZE,
  hotScore,
  MY_LISTS_MAX,
  type CreatePostInput,
  type FeedPage,
  type FeedQueryInput,
  type FeedSort,
  type NewPostsQuery,
  type Post,
  type PostMedia,
  type PublicAuthor,
} from '@circle/shared';
import type { Clock } from '../../clock';
import type { UnitOfWork } from '../../db/transaction';
import { AppError } from '../../http/errors';
import type { AccountsService } from '../accounts';
import type { Viewer } from '../auth';
import type { AttachedMedia, MediaAttacher } from '../media';
import type { NotificationSender } from '../notifications';
import type { StatsCounter } from '../stats';
import { transitionPost } from './postState';
import type { FeedRepository } from './repository';
import type { FeedPosition, PostPolls, PostPreview, PostRecord, ReplyCounts } from './types';

/**
 * Community feed posts (docs/TECH.md → Community feed, build steps 1–3). Owned by the feed module.
 * - Anyone signed in posts text with one flair, anonymously or with their enrollment number
 *   (staff and faculty: always anonymous), optionally with a poll (votes go to the polls module)
 *   or up to 5 ready photos, or one ready video with its cover (media module); only one of the
 *   three, created with the post in one unit of work.
 * - Reply counts come from the threads module, poll views from the polls module, photos and
 *   videos from the media module (ports, each one batched per page).
 * - Deleting a post (author or admin) deletes its photo and video files and rows (privacy).
 * - Hot and New orders, 20 per page, keyset cursors; flair and text filters.
 * - Upvotes and saves are idempotent on/off; the author deletes (published → removed). An upvote
 *   actually turned on notifies the author through the `NotificationSender` port (never throws).
 * - "New posts ↑" counts published posts newer than the client's newest (step 6).
 * - An admin removes any post without a viewer, never looking up who wrote it (step 7).
 * Rate limits are per account, in the routes (`accountRateLimit`).
 */
export interface FeedService {
  /** One page of published posts; `nextCursor` is null on the last page. 400 for a bad cursor. */
  list(viewer: Viewer, query: FeedQueryInput): Promise<FeedPage>;
  /** 404 if unknown or removed. */
  get(viewer: Viewer, postId: string): Promise<Post>;
  /**
   * For a shared link's preview (no viewer): flair, text and first image of a published post, or
   * null if unknown or removed. Never looks up the author.
   */
  preview(postId: string): Promise<PostPreview | null>;
  /**
   * With `pollOptions`, the post and its poll (open `pollDays`, default 1) are created together;
   * with `photoIds`, the post and its photos (see MediaAttacher.attach); with `video`, the post,
   * its video and cover (MediaAttacher.attachVideo). 400 for more than one of the three.
   */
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
  /** How many published posts are newer than `since` (with the flair filter, if any). */
  newCount(query: NewPostsQuery): Promise<{ count: number }>;
  /**
   * Admin remove (the `admin:remove` command): published → removed with no viewer, and nobody is
   * looked up. 404 if unknown; 409 if already removed.
   */
  adminRemove(postId: string): Promise<void>;
}

export interface FeedServiceDeps {
  repo: FeedRepository;
  accounts: Pick<AccountsService, 'getPublicProfiles'>;
  replies: ReplyCounts;
  polls: PostPolls;
  media: MediaAttacher;
  /** Makes a post and its poll or photos one all-or-nothing write. */
  transaction: UnitOfWork;
  /** Admin page counters: posts (by flair), polls, photos, videos, upvotes, saves, share opens, feed opens. */
  stats: StatsCounter;
  /** The bell: "Your post got an upvote". */
  notifications: NotificationSender;
  now: Clock;
}

const ANONYMOUS: PublicAuthor = { kind: 'anonymous' };

/** "0:42", "2:00": the duration as the pill shows it, for the alt text. */
function clock(sec: number): string {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function postMediaOf(m: AttachedMedia | undefined): PostMedia | undefined {
  if (!m) return undefined;
  if (m.kind === 'video') {
    const { url, posterUrl, durationSec } = m;
    return { kind: 'video', url, posterUrl, durationSec, alt: `Video, ${clock(durationSec)}` };
  }
  return { kind: 'photos', photos: m.urls.map((url, i) => ({ url, alt: `Photo ${i + 1} of ${m.urls.length}` })) };
}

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

export function createFeedService({
  repo,
  accounts,
  replies,
  polls,
  media,
  transaction,
  stats,
  notifications,
  now,
}: FeedServiceDeps): FeedService {
  async function toPosts(viewer: Viewer, rows: PostRecord[]): Promise<Post[]> {
    // Anonymous authors are never looked up, so nothing about them can leak into a response.
    const named = rows.filter((r) => !r.anonymous).map((r) => r.authorId);
    const ids = rows.map((r) => r.id);
    const [profiles, marks, replyCounts, pollViews, attached] = await Promise.all([
      named.length > 0 ? accounts.getPublicProfiles(named) : Promise.resolve(new Map()),
      repo.marksOf(viewer.authorId, ids),
      replies.countFor(ids),
      polls.viewsFor(viewer, ids),
      media.attachedFor('post', ids),
    ]);
    return rows.map((r) => {
      const enrollment = r.anonymous ? null : profiles.get(r.authorId)?.enrollment;
      const poll = pollViews.get(r.id);
      const postMedia = postMediaOf(attached.get(r.id));
      return {
        id: r.id,
        flair: r.flair,
        text: r.text,
        createdAt: r.createdAt.toISOString(),
        author: enrollment ? { kind: 'enrollment', enrollment } : ANONYMOUS,
        ...(postMedia ? { media: postMedia } : {}),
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

  /**
   * published → removed. Photos and video go first (files, then rows): if that fails the post is still
   * published, so deleting it again retries; nothing of a removed post stays in storage.
   */
  async function removePost(row: PostRecord): Promise<void> {
    transitionPost(row.status, 'removed');
    await media.deleteFor({ purpose: 'post', id: row.id });
    if (!(await repo.remove(row.id, now()))) throw notFound();
  }

  return {
    async list(viewer, query) {
      // Read before the query, so a post created while it runs counts as new ("New posts ↑" uses it as `since`).
      const asOf = now().toISOString();
      const q = query.q?.trim();
      const rows = await repo.listFeed({
        sort: query.sort,
        flair: query.flair,
        q: q ? q : undefined,
        after: query.cursor ? decodeCursor(query.sort, query.cursor) : undefined,
        limit: FEED_PAGE_SIZE + 1,
      });
      // "Most used feature": opening the feed is its first page (later pages are scrolling).
      if (!query.cursor) await stats.count('open.feed');
      const page = rows.slice(0, FEED_PAGE_SIZE);
      const last = page[page.length - 1];
      return {
        posts: await toPosts(viewer, page),
        nextCursor: rows.length > FEED_PAGE_SIZE && last ? encodeCursor(query.sort, last) : null,
        asOf,
      };
    },

    async get(viewer, postId) {
      return toPost(viewer, await mustFindPublished(postId));
    },

    async preview(postId) {
      const row = await repo.findById(postId);
      if (!row || row.status !== 'published') return null;
      // Only real published posts count (CloudFront caches each page 5 minutes, so this is a floor).
      await stats.count('share.opened');
      const attached = (await media.attachedFor('post', [row.id])).get(row.id);
      const imageUrl = !attached ? null : attached.kind === 'video' ? attached.posterUrl : (attached.urls[0] ?? null);
      return { flair: row.flair, text: row.text, imageUrl };
    },

    async create(viewer, input) {
      if (input.imageLabel !== undefined) throw new AppError('invalid', 'imageLabel: attach photos with photoIds.');
      const { pollOptions, photoIds, video } = input;
      if (pollOptions && photoIds) throw new AppError('invalid', 'A post can have photos or a poll, not both.');
      if (video && photoIds) throw new AppError('invalid', 'A post can have photos or a video, not both.');
      if (video && pollOptions) throw new AppError('invalid', 'A post can have a video or a poll, not both.');
      const createdAt = now();
      // All or nothing: a failed poll insert or a photo or video that can't be used rolls the post back too.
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
        if (photoIds) await media.attach(viewer.authorId, { purpose: 'post', id: inserted.id }, photoIds);
        if (video) await media.attachVideo(viewer.authorId, { purpose: 'post', id: inserted.id }, video);
        return inserted;
      });
      // Counted once the post is committed. Flair only, never who; a video's cover is not a photo.
      await stats.count('post.created', { flair: row.flair });
      if (row.anonymous) await stats.count('post.created.anonymous');
      if (pollOptions) await stats.count('poll.created');
      if (photoIds) await stats.count('media.photo', { n: photoIds.length });
      if (video) await stats.count('media.video');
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
      await removePost(row);
    },

    async setUpvote(viewer, postId, on) {
      const result = await repo.setUpvote(postId, viewer.authorId, on, now(), hotScore);
      if (!result) throw notFound();
      if (on && result.changed) {
        await stats.count('post.upvoted');
        await notifications.upvoted({ target: 'post', postId, authorId: result.post.authorId, voterAuthorId: viewer.authorId });
      }
      return toPost(viewer, result.post);
    },

    async setSaved(viewer, postId, on) {
      if (on) await mustFindPublished(postId);
      const changed = await repo.setSave(postId, viewer.authorId, on, now());
      if (on && changed) await stats.count('post.saved');
      return toPost(viewer, await mustFindPublished(postId));
    },

    async saved(viewer) {
      return toPosts(viewer, await repo.listSaved(viewer.authorId, MY_LISTS_MAX));
    },

    async mine(viewer) {
      return toPosts(viewer, await repo.listByAuthor(viewer.authorId, MY_LISTS_MAX));
    },

    async newCount(query) {
      return { count: await repo.countPublishedSince(new Date(query.since), query.flair) };
    },

    async adminRemove(postId) {
      const row = await repo.findById(postId);
      if (!row) throw notFound();
      await removePost(row);
    },
  };
}
