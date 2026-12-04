import { z } from 'zod';
import { publicAuthor } from './authors';

/** Every post has exactly one flair. Fixed list, managed by us (docs/PRODUCT.md → Community feed). */
export const FLAIRS = [
  { id: 'question', label: 'Question' },
  { id: 'discussion', label: 'Discussion' },
  { id: 'rant', label: 'Rant' },
  { id: 'confession', label: 'Confession' },
  { id: 'meme', label: 'Meme' },
  { id: 'help', label: 'Help' },
  { id: 'event', label: 'Event' },
  { id: 'academics', label: 'Academics' },
  { id: 'hostel', label: 'Hostel' },
  { id: 'food', label: 'Food' },
  { id: 'other', label: 'Other' },
] as const;

export const flairId = z.enum(FLAIRS.map((f) => f.id) as [FlairId, ...FlairId[]]);
export type FlairId = (typeof FLAIRS)[number]['id'];

export const flairLabel = (id: FlairId): string => FLAIRS.find((f) => f.id === id)?.label ?? id;

/** Feed order: Hot (default) or New. */
export const FEED_SORTS = ['hot', 'new'] as const;
export const feedSort = z.enum(FEED_SORTS);
export type FeedSort = z.infer<typeof feedSort>;

/** Posts per feed page ("load more" fetches the next 20). */
export const FEED_PAGE_SIZE = 20;

/** Query of `GET /api/feed/posts`. No flair = every flair. `cursor` is the previous page's `nextCursor`. */
export const feedQuery = z.object({
  sort: feedSort.default('hot'),
  flair: flairId.optional(),
  q: z.string().trim().max(100).optional(),
  cursor: z.string().max(200).optional(),
});
export type FeedQueryInput = z.infer<typeof feedQuery>;

/** Spam limits per account (docs/PRODUCT.md → Community feed). Over the limit: 429. */
export const FEED_LIMITS = {
  postsPerHour: 5,
  repliesPerHour: 60,
  /** Post and reply upvotes share this budget. */
  upvotesPerHour: 300,
} as const;

/** How many posts the Saved and "Your posts" lists show (newest first). */
export const MY_LISTS_MAX = 50;

/** Seconds of age worth one 10× in upvotes (12.5 hours), as in Reddit's hot ranking. */
const HOT_DECAY_SECONDS = 45_000;

/**
 * Hot score: upvotes against age. Newer posts start higher, so old ones sink without ever being
 * recalculated; only an upvote changes a post's score. Same formula in the mock and the backend.
 */
export function hotScore(upvotes: number, createdAt: Date | string): number {
  const seconds = new Date(createdAt).getTime() / 1000;
  return Math.log10(Math.max(upvotes, 1)) + seconds / HOT_DECAY_SECONDS;
}

export const POST_MAX_LENGTH = 500;
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 4;

/** How long a poll stays open, in days (default 1). */
export const POLL_DAYS = [1, 3, 7] as const;
export const pollDays = z.union([z.literal(1), z.literal(3), z.literal(7)]);
export type PollDays = z.infer<typeof pollDays>;

const pollOptionWithVotes = z.object({ id: z.string(), label: z.string(), votes: z.number().int().nonnegative() });

/**
 * Poll as seen by the current student (docs/TECH.md → State machines → Poll / vote). Per-option
 * counts are sent only after they vote, or to everyone once the poll has closed (`endsAt` passed).
 */
export const pollView = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('not_voted'),
    options: z.array(z.object({ id: z.string(), label: z.string() })),
    totalVotes: z.number().int().nonnegative(),
    endsAt: z.string(),
  }),
  z.object({
    status: z.literal('voted'),
    options: z.array(pollOptionWithVotes),
    myOptionId: z.string(),
    totalVotes: z.number().int().nonnegative(),
    endsAt: z.string(),
  }),
  z.object({
    status: z.literal('closed'),
    options: z.array(pollOptionWithVotes),
    /** null when I never voted. */
    myOptionId: z.string().nullable(),
    totalVotes: z.number().int().nonnegative(),
    endsAt: z.string(),
  }),
]);
export type PollView = z.infer<typeof pollView>;

/** Most photos one post can carry. */
export const POST_PHOTOS_MAX = 5;

/**
 * Photos or one video on a post (output). Photos are uploaded through `./media` and attached with
 * `CreatePostInput.photoIds`; a video and its cover with `CreatePostInput.video`.
 * `durationSec` drives the duration pill; `posterUrl` shows before the video plays.
 */
export const postMedia = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('photos'),
    photos: z.array(z.object({ url: z.string().min(1), alt: z.string() })).min(1).max(POST_PHOTOS_MAX),
  }),
  z.object({
    kind: z.literal('video'),
    url: z.string().min(1),
    posterUrl: z.string().min(1),
    durationSec: z.number().nonnegative(),
    alt: z.string(),
  }),
]);
export type PostMedia = z.infer<typeof postMedia>;

export const post = z.object({
  id: z.string(),
  flair: flairId,
  text: z.string().max(POST_MAX_LENGTH),
  createdAt: z.string(),
  author: publicAuthor,
  imageLabel: z.string().optional(),
  media: postMedia.optional(),
  poll: pollView.optional(),
  replyCount: z.number().int().nonnegative(),
  upvotes: z.number().int().nonnegative(),
  upvotedByMe: z.boolean(),
  savedByMe: z.boolean(),
  isMine: z.boolean(),
});
export type Post = z.infer<typeof post>;

/** "New posts ↑": how many published posts are newer than `since` (an ISO time), with the same flair filter. */
export const newPostsQuery = z.object({ since: z.string().datetime(), flair: flairId.optional() });
export type NewPostsQuery = z.infer<typeof newPostsQuery>;
export const newPostsCount = z.object({ count: z.number().int().nonnegative() });

/** How often the Feed asks for the new-posts count. */
export const NEW_POSTS_POLL_MS = 30_000;

/** One page of the feed. `nextCursor` is opaque: pass it back to get the next page; null at the end. */
export const feedPage = z.object({
  posts: z.array(post),
  nextCursor: z.string().nullable(),
  /** The server's time when this page was read: "New posts ↑" counts posts newer than the first page's. */
  asOf: z.string(),
});
export type FeedPage = z.infer<typeof feedPage>;

export const createPostInput = z
  .object({
    flair: flairId,
    text: z.string().trim().min(1).max(POST_MAX_LENGTH),
    anonymous: z.boolean(),
    imageLabel: z.string().optional(),
    /** Ready photo uploads (`./media`), in order. Not with a poll. */
    photoIds: z.array(z.uuid()).min(1).max(POST_PHOTOS_MAX).optional(),
    /** One ready video upload and its cover (a ready photo upload). Not with photos or a poll. */
    video: z.object({ mediaId: z.uuid(), posterId: z.uuid() }).optional(),
    pollOptions: z.array(z.string().trim().min(1).max(60)).min(POLL_MIN_OPTIONS).max(POLL_MAX_OPTIONS).optional(),
    /** Only with `pollOptions`; default 1. */
    pollDays: pollDays.optional(),
  });

export const voteInput = z.object({ optionId: z.string().min(1).max(64) });
export type VoteInput = z.infer<typeof voteInput>;
export type CreatePostInput = z.infer<typeof createPostInput>;

/** Reply order in a thread (top-level replies; children always read oldest first). */
export const REPLY_SORTS = ['top', 'newest'] as const;
export const replySort = z.enum(REPLY_SORTS);
export type ReplySort = z.infer<typeof replySort>;

/**
 * A reply, Instagram style: you can reply to the post or to any reply, but on screen it stays flat
 * under its first-level reply (`parentId`), showing "replying to …" (`replyingTo`).
 */
export const reply = z.object({
  id: z.string(),
  /** The first-level reply this sits under; null for a first-level reply. */
  parentId: z.string().nullable(),
  /** Who this answers, as everyone in the thread sees them; null when it answers the post. */
  replyingTo: z.object({ author: publicAuthor, isOp: z.boolean() }).nullable(),
  /** Empty when deleted. */
  text: z.string().max(POST_MAX_LENGTH),
  createdAt: z.string(),
  /** `anonymous` for every anonymous author (OP or not), else first name (+ course / year if allowed). */
  author: publicAuthor,
  isOp: z.boolean(),
  /** Always false in a thread: deleted replies are left out (replies under them stay). Kept for older clients. */
  deleted: z.boolean(),
  upvotes: z.number().int().nonnegative(),
  upvotedByMe: z.boolean(),
  isMine: z.boolean(),
});
export type Reply = z.infer<typeof reply>;

export const createReplyInput = z.object({
  /** The reply being answered; null to answer the post. The server works out `parentId`. */
  replyToId: z.string().nullable(),
  text: z.string().trim().min(1).max(POST_MAX_LENGTH),
  anonymous: z.boolean(),
});
export type CreateReplyInput = z.infer<typeof createReplyInput>;
