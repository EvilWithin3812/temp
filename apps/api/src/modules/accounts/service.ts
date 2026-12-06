import type { ConfirmDetailsInput, Me, PendingDetails, VisibilityPatch } from '@circle/shared';
import { campusDay } from '../../campusTime';
import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import type { StatsCounter } from '../stats';
import { assertTransition, signInGate, type AccountStatus, type SignInGate } from './accountMachine';
import { classifyEmail, courseName, maskEmail, yearOfStudy } from './enrollment';
import type { AccountsRepository } from './repository';
import type { Account, AccountRef, PublicProfile } from './types';

/** What Microsoft told us about the person, already verified and domain-checked by `auth`. */
export type MicrosoftProfile = {
  oid: string;
  /** Lowercased `preferred_username`. Used to derive fields, never stored. */
  email: string;
  name: string | null;
};

export type AccountsService = ReturnType<typeof createAccountsService>;
export type { SignInGate };

/** People are shown by first name only. */
function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

/**
 * The accounts module's public interface. Other modules never touch `identity.*` directly, and
 * nothing here hands out an email: content gets an `AccountRef` (who is signed in) or a
 * `PublicProfile` (first name + enrollment), both keyed by the random author id.
 */
export function createAccountsService(deps: {
  repo: AccountsRepository;
  now?: Clock;
  /**
   * Called after an account moves to a status that may not hold sessions (suspended,
   * deactivated). The owner of sessions ends them here; accounts never touches sessions itself.
   */
  onRevoked: (accountId: string) => Promise<void>;
  /** Counts sign-ups (`account.created`) for the admin page. */
  stats: StatsCounter;
}) {
  const { repo, stats } = deps;
  const now = deps.now ?? (() => new Date());
  /** Accounts already marked seen today by this server, so each is written at most once a day. */
  let seenToday = { day: '', ids: new Set<string>() };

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
      firstName: firstName(a.fullName),
      fullName: a.fullName,
      ...studentFields(a),
      maskedEmail: a.maskedEmail,
      visibility: a.visibility,
    };
  }

  /** The viewer for an active account; null for any other status. */
  function toRef(a: Account): AccountRef | null {
    if (a.status !== 'active' || a.authorId === null) return null;
    return { accountId: a.id, authorId: a.authorId, kind: a.kind, enrollment: a.enrollment };
  }

  function toPublic(a: Account): PublicProfile | null {
    if (a.fullName === null) return null;
    const { course, year } = studentFields(a);
    return {
      name: firstName(a.fullName),
      enrollment: a.enrollment,
      course: a.visibility.course ? course : null,
      year: a.visibility.year ? year : null,
    };
  }

  return {
    /**
     * Finds the account for this Microsoft user, creating it as `unverified` on first sign-in.
     * Throws `EnrollmentTaken` if another Microsoft account already holds the enrollment.
     */
    async findOrCreate(profile: MicrosoftProfile): Promise<Account> {
      const existing = await repo.findByOid(profile.oid);
      if (existing) return existing;
      const identity = classifyEmail(profile.email);
      await repo.insertIfAbsent({
        msOid: profile.oid,
        kind: identity.kind,
        fullName: profile.name,
        enrollment: identity.kind === 'student' ? identity.enrollment : null,
        programmeCode: identity.kind === 'student' ? identity.programmeCode : null,
        batchYear: identity.kind === 'student' ? identity.batchYear : null,
        maskedEmail: maskEmail(profile.email, identity),
      });
      const created = await repo.findByOid(profile.oid);
      if (!created) throw new Error('Account insert did not persist.');
      return created;
    },

    getById(id: string): Promise<Account | null> {
      return repo.findById(id);
    },

    signInGate(account: Account): SignInGate {
      return signInGate(account.status);
    },

    /**
     * unverified → active. Microsoft's name wins when it gave one; the typed name is used only
     * when it didn't. The account's random author_id is created in the same transaction.
     */
    async confirmDetails(accountId: string, input: ConfirmDetailsInput): Promise<Me> {
      const account = await repo.withLockedAccount(accountId, async (current, tx) => {
        if (!current || current.status !== 'unverified') {
          throw new AppError('forbidden', 'Your details are already confirmed.');
        }
        assertTransition(current.status, 'active');
        const updated = await tx.updateConfirmed({ status: 'active', fullName: current.fullName ?? input.fullName });
        await tx.insertAuthorLink();
        return updated;
      });
      // The sign-up moment (docs/TECH.md decision 29): an account counts once it confirms its details.
      await stats.count('account.created');
      return toMe(account);
    },

    /**
     * Status changes other than confirming (moderation, deactivation) go through the machine.
     * Moving to a status that can't sign in ends every session, after the change commits.
     */
    async changeStatus(accountId: string, to: Exclude<AccountStatus, 'unverified'>): Promise<void> {
      await repo.withLockedAccount(accountId, async (current, tx) => {
        if (!current) throw new AppError('not_found', 'Account not found.');
        assertTransition(current.status, to);
        await tx.updateStatus(to);
      });
      if (signInGate(to) !== 'allowed') await deps.onRevoked(accountId);
    },

    /**
     * You → "Plan members see": changes the given switches (course, year, interests) of an active
     * account and returns the updated `Me` (what `/api/auth/session` returns from then on).
     */
    async updateVisibility(accountId: string, patch: VisibilityPatch): Promise<Me> {
      const account = await repo.withLockedAccount(accountId, async (current, tx) => {
        if (!current || current.status !== 'active') throw new AppError('not_found', 'Account not found.');
        return tx.updateVisibility({ ...current.visibility, ...patch });
      });
      return toMe(account);
    },

    /**
     * Marks the account active today (IST) for the admin page's active users, at most once per
     * account per day per server. Throws only if storing fails (the next request tries again);
     * auth calls it without ever failing a request.
     */
    async markSeen(accountId: string): Promise<void> {
      const day = campusDay(now());
      if (seenToday.day !== day) seenToday = { day, ids: new Set() };
      if (seenToday.ids.has(accountId)) return;
      seenToday.ids.add(accountId);
      try {
        await repo.markSeen(accountId, day);
      } catch (err) {
        seenToday.ids.delete(accountId);
        throw err;
      }
    },

    toPendingDetails(a: Account): PendingDetails {
      return { kind: a.kind, fullName: a.fullName, ...studentFields(a) };
    },

    toMe,
    toRef,

    /** The active account with this enrollment number, as a viewer. Used by the dev login. */
    async findByEnrollment(enrollment: string): Promise<AccountRef | null> {
      const a = await repo.findByEnrollment(enrollment);
      return a ? toRef(a) : null;
    },

    async getPublicProfile(authorId: string): Promise<PublicProfile | null> {
      const [a] = await repo.findByAuthorIds([authorId]);
      return a ? toPublic(a) : null;
    },

    /** Profiles keyed by author id. Unknown ids are simply absent. */
    async getPublicProfiles(authorIds: readonly string[]): Promise<Map<string, PublicProfile>> {
      const rows = await repo.findByAuthorIds([...new Set(authorIds)]);
      const out = new Map<string, PublicProfile>();
      for (const a of rows) {
        const p = toPublic(a);
        if (a.authorId !== null && p) out.set(a.authorId, p);
      }
      return out;
    },

    /** Every active account as `{ name, enrollment }`. Only for the dev "Testing as" picker. */
    async listPublicProfiles(): Promise<PublicProfile[]> {
      return (await repo.listActive()).flatMap((a) => toPublic(a) ?? []);
    },
  };
}
