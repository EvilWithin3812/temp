import type { Visibility } from '@circle/shared';
import type { AccountStatus } from './accountMachine';
import type { Account, NewAccount } from './types';

/** Writes allowed while an account row is locked (see `withLockedAccount`). */
export interface AccountWriter {
  updateConfirmed(v: { status: AccountStatus; fullName: string }): Promise<Account>;
  /** Creates the account's random author id. */
  insertAuthorLink(): Promise<void>;
  updateStatus(status: AccountStatus): Promise<void>;
  /** Replaces the "Plan members see" switches. */
  updateVisibility(visibility: Visibility): Promise<Account>;
}

/**
 * Storage for `identity.*` only. No rules here: the service decides, this reads and writes.
 * Implemented on Postgres (role circle_identity) and in memory (unit tests).
 */
export interface AccountsRepository {
  findByOid(msOid: string): Promise<Account | null>;
  findById(id: string): Promise<Account | null>;
  findByEnrollment(enrollment: string): Promise<Account | null>;
  findByAuthorIds(authorIds: readonly string[]): Promise<Account[]>;
  /** Active accounts, oldest first. */
  listActive(): Promise<Account[]>;
  /** Inserts as `unverified`; does nothing if the oid exists. Throws `EnrollmentTaken`. */
  insertIfAbsent(account: NewAccount): Promise<void>;
  /** Marks the account as seen on this IST day (`YYYY-MM-DD`); does nothing if already marked. */
  markSeen(accountId: string, day: string): Promise<void>;
  /** Locks the account row and runs `fn` in one transaction: its writes commit together or not at all. */
  withLockedAccount<T>(id: string, fn: (current: Account | null, tx: AccountWriter) => Promise<T>): Promise<T>;
}
