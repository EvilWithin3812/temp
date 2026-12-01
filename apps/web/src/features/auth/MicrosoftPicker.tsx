import { UNIVERSITY_DOMAIN } from '@circle/shared';
import { Sheet } from '../../ui';
import { cx } from '../../lib/cx';
import { MicrosoftLogo } from './MicrosoftLogo';
import type { SignInState } from './signInMachine';
import s from './SignIn.module.css';

/**
 * Simulated Microsoft account picker. In production this is Microsoft's own page; here the
 * prototype offers one university account and one personal account to show the rejection.
 * The addresses are visible only on this sign-in sheet.
 */
const ACCOUNTS = [
  { email: 'e23bbau0107@bennett.edu.in', name: 'Kabir Malhotra', initials: 'KM', soft: false },
  { email: 'kabir.m@outlook.com', name: 'Kabir', initials: 'K', soft: true },
] as const;

interface MicrosoftPickerProps {
  state: SignInState;
  onPick: (account: string) => void;
  onClose: () => void;
}

export function MicrosoftPicker({ state, onPick, onClose }: MicrosoftPickerProps) {
  const checking = state.status === 'ms_checking';
  const error = state.status === 'ms_picking' ? state.error : null;
  return (
    <Sheet open title="Pick an account" onClose={checking ? noop : onClose}>
      <div className={s.msHead}>
        <MicrosoftLogo size={16} />
        <span>Microsoft sign-in · test accounts</span>
      </div>
      <h2 className={s.msTitle}>Pick an account</h2>
      {state.status === 'personal_rejected' && (
        <div role="alert" className={s.alert}>
          That's a personal account. Use your <strong>{UNIVERSITY_DOMAIN}</strong> account to join.
        </div>
      )}
      {error && <div role="alert" className={s.alert}>{error}</div>}
      <div className={s.accounts} aria-busy={checking}>
        {ACCOUNTS.map((a) => (
          <button key={a.email} type="button" className={s.account} disabled={checking} onClick={() => onPick(a.email)}>
            <span className={cx(s.accountAvatar, a.soft && s.accountAvatarSoft)} aria-hidden="true">{a.initials}</span>
            <span className={s.accountText}>
              <span className={s.accountName}>{a.name}</span>
              <span className={s.accountEmail}>{a.email}</span>
            </span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

const noop = () => {};
