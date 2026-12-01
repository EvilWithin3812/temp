import type { ReplyStatus } from './replyState';

/** A reply as stored. The author is a random author id, which never leaves the server. */
export interface ReplyRecord {
  id: string;
  postId: string;
  authorId: string;
  anonymous: boolean;
  /** The first-level reply this sits under; null for a first-level reply. */
  parentId: string | null;
  /** The reply it answers; null when it answers the post. */
  replyToId: string | null;
  text: string;
  status: ReplyStatus;
  upvotes: number;
  createdAt: Date;
  removedAt: Date | null;
  /** The author's Anon N in this thread, if they have one (shown only on anonymous replies). */
  label: number | null;
}

export type NewReply = Pick<ReplyRecord, 'postId' | 'authorId' | 'anonymous' | 'parentId' | 'replyToId' | 'text' | 'createdAt'>;
