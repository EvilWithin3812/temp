import { expect } from 'vitest';
import { DEV_ACCOUNTS } from '../modules/accounts/devAccounts';

/**
 * What a named post, reply or Lost & Found item shows for a dev account: first name, and (both on
 * by default) course and year. Never the enrollment number.
 */
export function namedAs(enrollment: string) {
  const account = DEV_ACCOUNTS.find((a) => a.enrollment === enrollment);
  if (!account) throw new Error(`No dev account ${enrollment}`);
  return { kind: 'named', name: account.fullName.split(' ')[0], course: expect.any(String), year: expect.any(Number) };
}
