import type { AccountRecord, NewAccount } from './types';

export interface AccountsRepository {
  findById(id: string): Promise<AccountRecord | null>;
  findByIds(ids: readonly string[]): Promise<AccountRecord[]>;
  findByEnrollment(enrollment: string): Promise<AccountRecord | null>;
  listAll(): Promise<AccountRecord[]>;
  /** Insert, or update the account with the same enrollment. Used by the dev seed. */
  upsertByEnrollment(account: NewAccount): Promise<AccountRecord>;
}
