import type { FlairId } from '@circle/shared';
import type { FeedFilter, NewPost, PostRecord, ViewerMarks } from './types';

export interface FeedRepository {
  /** Inserts a `published` post with no upvotes. */
  insert(post: NewPost): Promise<PostRecord>;
  /** Any status (the service decides what a removed post means). */
  findById(id: string): Promise<PostRecord | null>;
  /**
   * Published posts in feed order: Hot = hot_score desc, id desc; New = created_at desc, id desc.
   * Filtered by flair and text, starting strictly after `after`, at most `limit`.
   */
  listFeed(filter: FeedFilter): Promise<PostRecord[]>;
  /** The author's published posts, newest first, at most `limit`. */
  listByAuthor(authorId: string, limit: number): Promise<PostRecord[]>;
  /** Published posts created strictly after `since`, with that flair if given ("New posts ↑"). */
  countPublishedSince(since: Date, flair?: FlairId): Promise<number>;
  /** Ids of every published post of the author. */
  publishedIdsByAuthor(authorId: string): Promise<string[]>;
  /** Text of the published ones among `ids`. */
  publishedTexts(ids: readonly string[]): Promise<Map<string, string>>;
  /** Published posts the person saved, most recently saved first, at most `limit`. */
  listSaved(authorId: string, limit: number): Promise<PostRecord[]>;
  /** `published → removed` only if still published (no lost updates); null otherwise. */
  remove(id: string, at: Date): Promise<PostRecord | null>;
  /**
   * Turns the person's upvote on or off (idempotent) and, if that changed anything, updates the
   * post's `upvotes` and `hotScore = rescore(upvotes, createdAt)`, all in one transaction under a
   * lock on the post. `changed` says whether the upvote was actually turned on or off. Null when
   * the post is missing or not published.
   */
  setUpvote(
    postId: string,
    authorId: string,
    on: boolean,
    at: Date,
    rescore: (upvotes: number, createdAt: Date) => number,
  ): Promise<{ post: PostRecord; changed: boolean } | null>;
  /** Saves or unsaves (idempotent); true if that changed anything. Doesn't check the post's status. */
  setSave(postId: string, authorId: string, on: boolean, at: Date): Promise<boolean>;
  /** Which of `postIds` the person has upvoted and saved. */
  marksOf(authorId: string, postIds: readonly string[]): Promise<ViewerMarks>;
}
