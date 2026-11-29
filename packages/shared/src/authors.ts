import { z } from 'zod';

/**
 * How an author appears to other students. This is the ONLY author shape that content
 * (posts, replies, lost & found, listings) may carry. It never contains an email or account id.
 * See docs/PRODUCT.md → Privacy.
 */
export const enrollmentNumber = z.string().regex(/^[A-Z]\d{2}[A-Z]{3,5}\d{4}$/);

export const publicAuthor = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('anonymous') }),
  /** Thread-scoped label: Anon 1, Anon 2… resets per thread. */
  z.object({ kind: z.literal('anon_label'), label: z.number().int().positive() }),
  z.object({ kind: z.literal('enrollment'), enrollment: enrollmentNumber }),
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
