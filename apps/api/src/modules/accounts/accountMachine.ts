/**
 * Account lifecycle. The only place that decides which status changes are allowed.
 *
 *   unverified → active        (details confirmed after first Microsoft sign-in)
 *   active ⇄ suspended         (moderation)
 *   any → deactivated          (terminal)
 *
 * Sign-in freshness is handled by the fixed 30-day session, not by an account state.
 */
export const ACCOUNT_STATUSES = ['unverified', 'active', 'suspended', 'deactivated'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

const TRANSITIONS: Record<AccountStatus, readonly AccountStatus[]> = {
  unverified: ['active', 'deactivated'],
  active: ['suspended', 'deactivated'],
  suspended: ['active', 'deactivated'],
  deactivated: [],
};

export function canTransition(from: AccountStatus, to: AccountStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export class InvalidAccountTransition extends Error {
  constructor(readonly from: AccountStatus, readonly to: AccountStatus) {
    super(`Account cannot go from ${from} to ${to}.`);
    this.name = 'InvalidAccountTransition';
  }
}

export function assertTransition(from: AccountStatus, to: AccountStatus): void {
  if (!canTransition(from, to)) throw new InvalidAccountTransition(from, to);
}

/** Who may get a session. Unverified accounts sign in to confirm their details. */
export type SignInGate = 'allowed' | 'suspended' | 'deactivated';

export function signInGate(status: AccountStatus): SignInGate {
  switch (status) {
    case 'unverified':
    case 'active':
      return 'allowed';
    case 'suspended':
      return 'suspended';
    case 'deactivated':
      return 'deactivated';
  }
}
