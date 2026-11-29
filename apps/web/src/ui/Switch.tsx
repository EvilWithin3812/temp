import type { ReactNode } from 'react';
import s from './controls.module.css';
import { cx } from '../lib/cx';

interface SwitchProps {
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  size?: 'md' | 'sm';
}

/** A whole-row switch: the label is part of the tap target. */
export function Switch({ label, hint, checked, onChange, size = 'md' }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={cx(s.switchRow, size === 'sm' && s.switchSmall)}
      onClick={() => onChange(!checked)}
    >
      <span className={s.switchText}>
        <span className={s.switchLabel}>{label}</span>
        {hint && <span className={s.switchHint}>{hint}</span>}
      </span>
      <span className={s.switchTrack} aria-hidden="true" />
    </button>
  );
}
