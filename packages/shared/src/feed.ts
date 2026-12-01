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
] as const;

export const flairId = z.enum(FLAIRS.map((f) => f.id) as [FlairId, ...FlairId[]]);
export type FlairId = (typeof FLAIRS)[number]['id'];

export const flairLabel = (id: FlairId): string => FLAIRS.find((f) => f.id === id)?.label ?? id;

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
  flair: flairId,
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
    flair: flairId,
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
