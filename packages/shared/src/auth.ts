import { z } from 'zod';
import { enrollmentNumber } from './authors';
import { accountKind, me } from './me';

/** Only Microsoft accounts on this domain (in Bennett's directory) can sign in. */
export const UNIVERSITY_DOMAIN = '@bennett.edu.in';

/** Shown on "Check your details." after Microsoft sign-in, before the account is active. */
export const pendingDetails = z.object({
  kind: accountKind,
  /** From Microsoft. null when Microsoft had no name → the student types it. */
  fullName: z.string().nullable(),
  /** Students only. Staff and faculty have no enrollment number, course or year. */
  enrollment: enrollmentNumber.nullable(),
  course: z.string().nullable(),
  year: z.number().int().min(1).max(6).nullable(),
});
export type PendingDetails = z.infer<typeof pendingDetails>;

export const confirmDetailsInput = z.object({
  /** Used only when Microsoft had no name; otherwise the server keeps Microsoft's. */
  fullName: z.string().trim().min(1).max(60),
  rideNameStyle: me.shape.rideNameStyle,
});
export type ConfirmDetailsInput = z.infer<typeof confirmDetailsInput>;

/** GET /auth/session. `pending` = signed in with Microsoft, details not confirmed yet. */
export const authSession = z.discriminatedUnion('status', [
  z.object({ status: z.literal('signed_out') }),
  z.object({ status: z.literal('pending'), details: pendingDetails }),
  z.object({ status: z.literal('active'), me }),
]);
export type AuthSession = z.infer<typeof authSession>;

/** Why Microsoft sign-in ended without a session. Sent back to the web app as `/sign-in?error=…`. */
export const signInError = z.enum(['not_bennett', 'suspended', 'cancelled', 'failed']);
export type SignInError = z.infer<typeof signInError>;
