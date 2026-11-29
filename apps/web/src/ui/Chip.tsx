import type { ReactNode } from 'react';
import s from './controls.module.css';
import { cx } from '../lib/cx';

interface ChipProps {
  selected?: boolean;
  onClick?: () => void;
  children: ReactNode;
}

/** Toggle chip. Unselected = chip grey, selected = ink. */
export function Chip({ selected = false, onClick, children }: ChipProps) {
  return (
    <button type="button" className={s.chip} aria-pressed={selected} onClick={onClick}>
      {children}
    </button>
  );
}

interface ChipGroupProps<T extends string> {
  label: string;
  options: readonly T[] | ReadonlyArray<{ value: T; label: string }>;
  value: T | null;
  onChange: (value: T) => void;
  /** Single horizontal scroll row instead of wrapping. */
  scroll?: boolean;
}

/** Single-choice chips (radiogroup). */
export function ChipGroup<T extends string>({ label, options, value, onChange, scroll }: ChipGroupProps<T>) {
  const items = options.map((o) => (typeof o === 'string' ? { value: o as T, label: o as string } : o));
  return (
    <div role="radiogroup" aria-label={label} className={cx(s.chipRow, scroll && s.chipRowScroll)}>
      {items.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={s.chip}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
