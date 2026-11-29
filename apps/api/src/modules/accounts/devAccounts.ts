import { UNIVERSITY_DOMAIN } from '@circle/shared';
import type { MicrosoftProfile } from './service';

export type DevAccount = { enrollment: string; fullName: string };

/** Test students for AUTH_MODE=dev. Same people as the web app's mock. */
export const DEV_ACCOUNTS: readonly DevAccount[] = [
  { enrollment: 'E23BBAU0107', fullName: 'Kabir Malhotra' },
  { enrollment: 'E22CSEU0451', fullName: 'Aarav Sharma' },
  { enrollment: 'E21ECEU0213', fullName: 'Meera Iyer' },
  { enrollment: 'E24BBAU0332', fullName: 'Riya Kapoor' },
  { enrollment: 'E23MECU0118', fullName: 'Dev Arora' },
  { enrollment: 'E25CSEU0907', fullName: 'Ishaan Verma' },
];

/**
 * What a Microsoft sign-in would hand accounts for this test student, with a fake `dev:` oid
 * that no real Microsoft account can have. The email is only used to derive fields (enrollment,
 * masked email), exactly like a real sign-in; it is never stored.
 */
export function devMicrosoftProfile(a: DevAccount): MicrosoftProfile {
  return { oid: `dev:${a.enrollment}`, email: `${a.enrollment.toLowerCase()}${UNIVERSITY_DOMAIN}`, name: a.fullName };
}
