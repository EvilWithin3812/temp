import { z } from 'zod';
import { publicAuthor } from './authors';

export const TOPICS = [
  { id: 'academics', label: 'Academics' },
  { id: 'hostel', label: 'Hostel life' },
  { id: 'food', label: 'Food' },
  { id: 'lost', label: 'Lost & Found' },
  { id: 'market', label: 'Marketplace' },
  { id: 'events', label: 'Events' },
  { id: 'feedback', label: 'Campus feedback' },
  { id: 'general', label: 'General' },
] as const;

export const topicId = z.enum(TOPICS.map((t) => t.id) as [TopicId, ...TopicId[]]);
export type TopicId = (typeof TOPICS)[number]['id'];

export const topicLabel = (id: TopicId): string => TOPICS.find((t) => t.id === id)?.label ?? id;

export const POST_MAX_LENGTH = 500;
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 4;

/** Poll as seen by the current student. Totals appear only after they vote. */
export const pollView = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('not_voted'),
    options: z.array(z.object({ id: z.string(), label: z.string() })),
    totalVotes: z.number().int().nonnegative(),
    endsAt: z.string(),
  }),
  z.object({
    status: z.literal('voted'),
    options: z.array(z.object({ id: z.string(), label: z.string(), votes: z.number().int().nonnegative() })),
    myOptionId: z.string(),
    totalVotes: z.number().int().nonnegative(),
    endsAt: z.string(),
  }),
]);
export type PollView = z.infer<typeof pollView>;

export const post = z.object({
  id: z.string(),
  topic: topicId,
  text: z.string().max(POST_MAX_LENGTH),
  createdAt: z.string(),
  author: publicAuthor,
  imageLabel: z.string().optional(),
  poll: pollView.optional(),
  replyCount: z.number().int().nonnegative(),
  upvotes: z.number().int().nonnegative(),
  upvotedByMe: z.boolean(),
  isMine: z.boolean(),
});
export type Post = z.infer<typeof post>;

export const createPostInput = z
  .object({
    topic: topicId,
    text: z.string().trim().min(1).max(POST_MAX_LENGTH),
    anonymous: z.boolean(),
    imageLabel: z.string().optional(),
    pollOptions: z.array(z.string().trim().min(1).max(60)).min(POLL_MIN_OPTIONS).max(POLL_MAX_OPTIONS).optional(),
  });
export type CreatePostInput = z.infer<typeof createPostInput>;

export const reply = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  text: z.string().max(POST_MAX_LENGTH),
  createdAt: z.string(),
  author: publicAuthor,
  isOp: z.boolean(),
  upvotes: z.number().int().nonnegative(),
  upvotedByMe: z.boolean(),
});
export type Reply = z.infer<typeof reply>;

export const createReplyInput = z.object({
  postId: z.string(),
  parentId: z.string().nullable(),
  text: z.string().trim().min(1).max(POST_MAX_LENGTH),
  anonymous: z.boolean(),
});
export type CreateReplyInput = z.infer<typeof createReplyInput>;
