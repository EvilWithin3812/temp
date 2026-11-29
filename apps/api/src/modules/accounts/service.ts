import { displayName } from './displayName';
import type { AccountsRepository } from './repository';
import type { AccountRecord, AccountRef, PublicProfile } from './types';

/**
 * Public interface of the accounts module. Nothing here returns an email: identity stays in
 * this module; other modules get an `AccountRef` (for auth) or a `PublicProfile` (for display).
 */
export interface AccountsService {
  findByEnrollment(enrollment: string): Promise<AccountRef | null>;
  getPublicProfile(accountId: string): Promise<PublicProfile | null>;
  getPublicProfiles(accountIds: readonly string[]): Promise<Map<string, PublicProfile>>;
  /** Every account as `{ name, enrollment }`. Only for the dev "Testing as" picker. */
  listPublicProfiles(): Promise<PublicProfile[]>;
}

function toPublic(a: AccountRecord): PublicProfile {
  return { name: displayName(a.fullName, a.nameStyle), enrollment: a.enrollment };
}

export function createAccountsService(repo: AccountsRepository): AccountsService {
  return {
    async findByEnrollment(enrollment) {
      const a = await repo.findByEnrollment(enrollment);
      return a ? { accountId: a.id, enrollment: a.enrollment } : null;
    },
    async getPublicProfile(accountId) {
      const a = await repo.findById(accountId);
      return a ? toPublic(a) : null;
    },
    async getPublicProfiles(accountIds) {
      const rows = await repo.findByIds([...new Set(accountIds)]);
      return new Map(rows.map((a) => [a.id, toPublic(a)]));
    },
    async listPublicProfiles() {
      return (await repo.listAll()).map(toPublic);
    },
  };
}
