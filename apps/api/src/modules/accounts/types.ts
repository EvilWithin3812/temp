import type { AccountKind, Visibility } from '@circle/shared';
import type { AccountStatus } from './accountMachine';

/** An identity row. Lives only inside the accounts module and auth; never sent to clients. */
export type Account = {
  id: string;
  kind: AccountKind;
  status: AccountStatus;
  fullName: string | null;
  enrollment: string | null;
  programmeCode: string | null;
  batchYear: number | null;
  maskedEmail: string;
  visibility: Visibility;
  /** The random id content uses for this person. Null until the account confirms its details. */
  authorId: string | null;
};

export type NewAccount = {
  msOid: string;
  kind: AccountKind;
  fullName: string | null;
  enrollment: string | null;
  programmeCode: string | null;
  batchYear: number | null;
  maskedEmail: string;
};

/**
 * Who is signed in, as other modules see them (the "viewer"). Content stores and compares
 * `authorId` only, never `accountId`. `enrollment` is null for staff and faculty.
 */
export type AccountRef = {
  accountId: string;
  authorId: string;
  kind: AccountKind;
  enrollment: string | null;
};

/**
 * What other people may see about an author: first name; for students the enrollment number (Buy &
 * Sell only) and their course and year, each only when they allow it (You → "Show with my name").
 */
export type PublicProfile = {
  name: string;
  enrollment: string | null;
  course: string | null;
  year: number | null;
};

/** Another Microsoft account already holds this enrollment number. Carries no values. */
export class EnrollmentTaken extends Error {
  constructor() {
    super('Enrollment already belongs to another account.');
    this.name = 'EnrollmentTaken';
  }
}
