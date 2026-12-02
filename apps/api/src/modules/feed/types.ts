import type { FeedSort, FlairId, PollDays, PollView } from '@circle/shared';
import type { Viewer } from '../auth';
import type { PostStatus } from './postState';

/** A post as stored. The author is a random author id, which never leaves the server. */
export interface PostRecord {
  id: string;
  authorId: string;
  anonymous: boolean;
  flair: FlairId;
  text: string;
  status: PostStatus;
  upvotes: number;
  /** `hotScore(upvotes, createdAt)` from packages/shared; changes only on an upvote. */
  hotScore: number;
  createdAt: Date;
  removedAt: Date | null;
}

export type NewPost = Pick<PostRecord, 'authorId' | 'anonymous' | 'flair' | 'text' | 'hotScore' | 'createdAt'>;

/** Where the previous page ended: the last post's sort key (hot score or created_at) and id. */
export type FeedPosition = { sort: 'hot'; score: number; id: string } | { sort: 'new'; createdAt: Date; id: string };

/** One feed page request, as the repository sees it. */
export interface FeedFilter {
  sort: FeedSort;
  flair?: FlairId;
  /** Case-insensitive "text contains". Already trimmed and non-empty. */
  q?: string;
  /** Strictly after this position, in the order of `sort`. Its `sort` always matches. */
  after?: FeedPosition;
  limit: number;
}

/**
 * What a shared link's preview may show about a published post (`/p/:id`, sharePreview.ts):
 * its flair, its text and one image (the first photo, or the video's cover; a same-origin path).
 * Nothing about the author, and no counts, votes or replies.
 */
export interface PostPreview {
  flair: FlairId;
  text: string;
  imageUrl: string | null;
}

/** What the viewer has done to some posts. */
export interface ViewerMarks {
  upvoted: Set<string>;
  saved: Set<string>;
}

// Ports. The feed imports neither threads nor polls: their services satisfy these, and threads
// reads posts only through `PostLookup` (wired in container.ts).

/** What threads may know about a post: its author (for the OP rule) and whether it was anonymous. */
export type ThreadPost = { authorId: string; anonymous: boolean };

/** What other modules may know about posts: published posts only (threads, notifications). */
export interface PostLookup {
  forThread(postId: string): Promise<ThreadPost | null>;
  /** Ids of the author's published posts. */
  publishedIdsBy(authorId: string): Promise<string[]>;
  /** Text of the published ones among `postIds` (others are absent). */
  publishedTexts(postIds: readonly string[]): Promise<Map<string, string>>;
}

/** Published replies per post (threads' service satisfies it). */
export interface ReplyCounts {
  countFor(postIds: readonly string[]): Promise<Map<string, number>>;
}

/** Polls on posts (polls' service satisfies it). */
export interface PostPolls {
  /** Joins the caller's unit of work, so a post never exists without its poll. */
  create(postId: string, poll: { options: readonly string[]; days: PollDays; createdAt: Date }): Promise<void>;
  viewsFor(viewer: Viewer, postIds: readonly string[]): Promise<Map<string, PollView>>;
  vote(viewer: Viewer, postId: string, optionId: string): Promise<void>;
}
