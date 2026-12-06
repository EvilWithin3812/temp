import { z } from 'zod';

/**
 * How an author appears to other students. This is the ONLY author shape that content
 * (posts, replies, lost & found, listings) may carry. It never contains an email or account id.
 * See docs/PRODUCT.md → Privacy.
 */
export const enrollmentNumber = z.string().regex(/^[A-Z]\d{2}[A-Z]{3,5}\d{4}$/);

/**
 * Posts, replies and Lost & Found items: "Anonymous", or a verified student by first name, plus
 * their course and year only when they allow each (You → "Show with my name"). Never the enrollment
 * number (it is half the sign-in email); only Buy & Sell shows that.
 */
export const publicAuthor = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('anonymous') }),
  z.object({
    kind: z.literal('named'),
    name: z.string().min(1).max(40),
    course: z.string().min(1).max(80).optional(),
    year: z.number().int().min(1).max(6).optional(),
  }),
]);
export type PublicAuthor = z.infer<typeof publicAuthor>;

/** People in rides, matches, plans and chats are shown by first name plus fields they allow. */
export const planMember = z.object({
  memberId: z.string(),
  displayName: z.string().min(1).max(40),
  course: z.string().optional(),
  year: z.number().int().min(1).max(6).optional(),
  isOrganizer: z.boolean(),
});
export type PlanMember = z.infer<typeof planMember>;
