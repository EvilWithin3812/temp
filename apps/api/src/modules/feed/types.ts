import type { FeedSort, FlairId } from '@circle/shared';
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

/** What the viewer has done to some posts. */
export interface ViewerMarks {
  upvoted: Set<string>;
  saved: Set<string>;
}
