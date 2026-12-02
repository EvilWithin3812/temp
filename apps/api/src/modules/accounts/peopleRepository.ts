import type { AccountKind } from '@circle/shared';
import type { AccountStatus } from './accountMachine';

/**
 * Read-only figures about accounts for the admin page (docs/TECH.md decision 29). Identity tables
 * only (`identity.accounts`, `identity.account_days`); never author links, never content.
 * "Signed up" means the account confirmed its details: any status but `unverified`.
 */
export interface PeopleFilter {
  /** Case-insensitive "contains" on the name or the enrollment number. */
  q?: string;
  kind?: AccountKind;
  programmeCodes?: { in: string[] } | { notIn: string[] };
  batchYear?: number;
}

/** Keyset position in the accounts list (newest first). */
export interface PeopleCursor {
  createdAt: Date;
  id: string;
}

export interface PersonRow {
  id: string;
  kind: AccountKind;
  status: AccountStatus;
  fullName: string | null;
  enrollment: string | null;
  programmeCode: string | null;
  batchYear: number | null;
  createdAt: Date;
  /** The latest IST day (`YYYY-MM-DD`) the account was seen, or null. */
  lastSeenDay: string | null;
}

export interface PeopleRepository {
  /** Signed-up accounts, only those created before `before` when given. */
  countSignedUp(before?: Date): Promise<number>;
  /** When the first signed-up account was created, or null. */
  firstSignUp(): Promise<Date | null>;
  /** Signed-up accounts grouped by kind, programme and batch. */
  breakdown(): Promise<{ kind: AccountKind; programmeCode: string | null; batchYear: number | null; n: number }[]>;
  /** Signed-up accounts matching the filter, newest first (created_at, id), strictly after `after`. */
  list(filter: PeopleFilter, after: PeopleCursor | null, limit: number): Promise<PersonRow[]>;
  countMatching(filter: PeopleFilter): Promise<number>;
  /** Distinct accounts seen on any IST day in [fromDay, toDay] (inclusive). */
  countActive(fromDay: string, toDay: string): Promise<number>;
  /** Accounts seen per IST day in [fromDay, toDay]; days with none are absent. */
  activeByDay(fromDay: string, toDay: string): Promise<{ day: string; n: number }[]>;
  /** Of the accounts signed up in [createdFrom, createdTo), how many were seen on or after `seenFromDay`. */
  returning(createdFrom: Date, createdTo: Date, seenFromDay: string): Promise<{ cohort: number; returned: number }>;
}
