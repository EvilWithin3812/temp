import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_STATUSES,
  assertTransition,
  canTransition,
  InvalidAccountTransition,
  signInGate,
} from '../src/modules/accounts/accountMachine';

describe('account machine', () => {
  it('allows exactly the documented transitions', () => {
    const allowed = ACCOUNT_STATUSES.flatMap((from) =>
      ACCOUNT_STATUSES.filter((to) => canTransition(from, to)).map((to) => `${from}→${to}`),
    );
    expect(allowed.sort()).toEqual(
      [
        'unverified→active',
        'unverified→deactivated',
        'active→suspended',
        'active→deactivated',
        'suspended→active',
        'suspended→deactivated',
      ].sort(),
    );
  });

  it('throws on a disallowed transition', () => {
    expect(() => assertTransition('deactivated', 'active')).toThrow(InvalidAccountTransition);
    expect(() => assertTransition('unverified', 'suspended')).toThrow(InvalidAccountTransition);
    expect(() => assertTransition('active', 'active')).toThrow(InvalidAccountTransition);
  });

  it('gates sign-in by status', () => {
    expect(signInGate('unverified')).toBe('allowed');
    expect(signInGate('active')).toBe('allowed');
    expect(signInGate('suspended')).toBe('suspended');
    expect(signInGate('deactivated')).toBe('deactivated');
  });
});
