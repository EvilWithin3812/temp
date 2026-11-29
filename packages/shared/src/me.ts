import { z } from 'zod';
import { enrollmentNumber } from './authors';

/** The signed-in student's own profile. `maskedEmail` is for the owner only and never leaves "You". */
export const me = z.object({
  firstName: z.string(),
  fullName: z.string(),
  enrollment: enrollmentNumber,
  course: z.string(),
  year: z.number().int().min(1).max(6),
  maskedEmail: z.string(),
  rideNameStyle: z.enum(['first', 'first_initial']),
  visibility: z.object({
    photo: z.boolean(),
    course: z.boolean(),
    year: z.boolean(),
    interests: z.boolean(),
  }),
  blockedCount: z.number().int().nonnegative(),
});
export type Me = z.infer<typeof me>;
export type Visibility = Me['visibility'];
