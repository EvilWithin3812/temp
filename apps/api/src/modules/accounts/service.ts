import type { Pool, PoolClient } from 'pg';
import type { ConfirmDetailsInput, Me, PendingDetails } from '@circle/shared';
import { AppError } from '../../http/errors';
import { assertTransition, signInGate, type AccountStatus, type SignInGate } from './accountMachine';
import { classifyEmail, courseName, maskEmail, yearOfStudy } from './enrollment';
import * as repo from './repository';
import type { Account } from './repository';

/** What Microsoft told us about the person, already verified and domain-checked by `auth`. */
export type MicrosoftProfile = {
  oid: string;
  /** Lowercased `preferred_username`. Used to derive fields, never stored. */
  email: string;
  name: string | null;
};

export type AccountsService = ReturnType<typeof createAccountsService>;
export type { Account, AccountStatus, SignInGate };

/** The accounts module's public interface. Other modules never touch `identity.*` directly. */
export function createAccountsService(deps: { pool: Pool; now?: () => Date }) {
  const { pool } = deps;
  const now = deps.now ?? (() => new Date());

  async function inTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  function studentFields(a: Account) {
    if (a.kind !== 'student' || a.batchYear === null || a.programmeCode === null) {
      return { enrollment: null, course: null, year: null };
    }
    return { enrollment: a.enrollment, course: courseName(a.programmeCode), year: yearOfStudy(a.batchYear, now()) };
  }

  /** Only for an account that has confirmed its details (so it has a name). */
  function toMe(a: Account): Me {
    if (a.fullName === null) throw new Error('Active account without a name.');
    return {
      kind: a.kind,
      firstName: a.fullName.split(/\s+/)[0] ?? a.fullName,
      fullName: a.fullName,
      ...studentFields(a),
      maskedEmail: a.maskedEmail,
      rideNameStyle: a.rideNameStyle,
      visibility: a.visibility,
      // The blocks module doesn't exist yet; this becomes a count from it.
      blockedCount: 0,
    };
  }

  return {
    /** Finds the account for this Microsoft user, creating it as `unverified` on first sign-in. */
    async findOrCreate(profile: MicrosoftProfile): Promise<Account> {
      const existing = await repo.findByOid(pool, profile.oid);
      if (existing) return existing;
      const identity = classifyEmail(profile.email);
      await repo.insertIfAbsent(pool, {
        msOid: profile.oid,
        kind: identity.kind,
        fullName: profile.name,
        enrollment: identity.kind === 'student' ? identity.enrollment : null,
        programmeCode: identity.kind === 'student' ? identity.programmeCode : null,
        batchYear: identity.kind === 'student' ? identity.batchYear : null,
        maskedEmail: maskEmail(profile.email, identity),
      });
      const created = await repo.findByOid(pool, profile.oid);
      if (!created) throw new Error('Account insert did not persist.');
      return created;
    },

    getById(id: string): Promise<Account | null> {
      return repo.findById(pool, id);
    },

    signInGate(account: Account): SignInGate {
      return signInGate(account.status);
    },

    /**
     * unverified → active. Microsoft's name wins when it gave one; the typed name is used only
     * when it didn't. The account's random author_id is created in the same transaction.
     */
    async confirmDetails(accountId: string, input: ConfirmDetailsInput): Promise<Me> {
      const account = await inTransaction(async (client) => {
        const current = await repo.findById(client, accountId, { forUpdate: true });
        if (!current || current.status !== 'unverified') {
          throw new AppError('forbidden', 'Your details are already confirmed.');
        }
        assertTransition(current.status, 'active');
        const updated = await repo.updateConfirmed(client, accountId, {
          status: 'active',
          fullName: current.fullName ?? input.fullName,
          rideNameStyle: input.rideNameStyle,
        });
        await repo.insertAuthorLink(client, accountId);
        return updated;
      });
      return toMe(account);
    },

    /** Status changes other than confirming (moderation, deactivation) go through the machine. */
    async changeStatus(accountId: string, to: Exclude<AccountStatus, 'unverified'>): Promise<void> {
      await inTransaction(async (client) => {
        const current = await repo.findById(client, accountId, { forUpdate: true });
        if (!current) throw new AppError('not_found', 'Account not found.');
        assertTransition(current.status, to);
        await repo.updateStatus(client, accountId, to);
      });
    },

    toPendingDetails(a: Account): PendingDetails {
      return { kind: a.kind, fullName: a.fullName, ...studentFields(a) };
    },

    toMe,
  };
}
