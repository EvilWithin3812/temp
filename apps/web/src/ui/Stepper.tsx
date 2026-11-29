import type { ReactNode } from 'react';
import { Icon } from './Icon';
import s from './controls.module.css';

interface StepperProps {
  label: ReactNode;
  hint?: ReactNode;
  /** Short noun for screen readers, e.g. "seats" → "Fewer seats". */
  unit: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

/** −/+ stepper clamped to [min, max]. */
export function Stepper({ label, hint, unit, value, min, max, onChange }: StepperProps) {
  return (
    <div className={s.stepper}>
      <span className={s.stepperText}>
        <span className={s.switchLabel}>{label}</span>
        {hint && <span className={s.switchHint}>{hint}</span>}
      </span>
      <button type="button" className={s.stepBtn} aria-label={`Fewer ${unit}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>
        <Icon name="minus" size={16} strokeWidth={2.4} />
      </button>
      <span className={s.stepValue} aria-live="polite">{value}</span>
      <button type="button" className={s.stepBtn} aria-label={`More ${unit}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>
        <Icon name="plus" size={16} strokeWidth={2.4} />
      </button>
    </div>
  );
}
