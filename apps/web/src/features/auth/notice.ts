import { signInError, type SignInError } from '@circle/shared';

/** Why the last Microsoft sign-in ended without a session, shown on the welcome step. */
export const NOTICE_TEXT: Record<SignInError, string> = {
  not_bennett: 'Use your @bennett.edu.in account to join.',
  suspended: 'Your account is suspended.',
  cancelled: 'Sign-in was cancelled.',
  failed: "Sign-in didn't work. Try again.",
};

/** The API sends the browser back to `/sign-in?error=<code>`. Unknown codes are ignored. */
export function parseNotice(raw: string | null): SignInError | undefined {
  const parsed = signInError.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}
