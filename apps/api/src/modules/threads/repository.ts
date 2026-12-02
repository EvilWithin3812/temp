import type { NewReply, ReplyRecord } from './types';

export interface ThreadsRepository {
  /** Inserts a `published` reply with no upvotes. */
  insert(reply: NewReply): Promise<ReplyRecord>;
  /** Any status. */
  findById(id: string): Promise<ReplyRecord | null>;
  /** Every reply of the post, any status, oldest first. */
  listForPost(postId: string): Promise<ReplyRecord[]>;
  /** `published → removed` only if still published (no lost updates); null otherwise. */
  remove(id: string, at: Date): Promise<ReplyRecord | null>;
  /**
   * Turns the person's upvote on or off (idempotent) and, if that changed anything, the reply's
   * `upvotes`, in one transaction under a lock on the reply. `changed` says whether the upvote was
   * actually turned on or off. Null when missing or not published.
   */
  setUpvote(replyId: string, authorId: string, on: boolean, at: Date): Promise<{ reply: ReplyRecord; changed: boolean } | null>;
  /** Which of `replyIds` the person has upvoted. */
  upvotedBy(authorId: string, replyIds: readonly string[]): Promise<Set<string>>;
  /** Text of the published ones among `replyIds` (others are absent). */
  publishedTexts(replyIds: readonly string[]): Promise<Map<string, string>>;
  /** Published replies per post (posts with none are absent). */
  countPublished(postIds: readonly string[]): Promise<Map<string, number>>;
}
