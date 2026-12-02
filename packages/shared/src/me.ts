import { z } from 'zod';
import { enrollmentNumber } from './authors';

/** Anyone with a Bennett account can join. Students have an enrollment number; staff and faculty don't. */
export const accountKind = z.enum(['student', 'staff']);
export type AccountKind = z.infer<typeof accountKind>;

/**
 * The signed-in user's own profile. `maskedEmail` is for the owner only and never leaves "You".
 * `enrollment`, `course` and `year` are null for staff and faculty, who always post anonymously.
 */
export const me = z.object({
  kind: accountKind,
  firstName: z.string(),
  fullName: z.string(),
  enrollment: enrollmentNumber.nullable(),
  course: z.string().nullable(),
  year: z.number().int().min(1).max(6).nullable(),
  maskedEmail: z.string(),
  visibility: z.object({
    course: z.boolean(),
    year: z.boolean(),
    interests: z.boolean(),
  }),
});
export type Me = z.infer<typeof me>;
export type Visibility = Me['visibility'];

/** PUT /api/me/visibility: any subset of the switches → the updated `Me`. */
export const visibilityPatch = me.shape.visibility.partial();
export type VisibilityPatch = z.infer<typeof visibilityPatch>;
