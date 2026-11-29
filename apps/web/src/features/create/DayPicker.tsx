import type { DayOption } from './schedule';
import s from './CreateSheet.module.css';

interface DayPickerProps {
  label: string;
  options: DayOption[];
  value: number;
  onChange: (offset: number) => void;
}

/** Two-line day chips (Today / Sun 29 …) as a single-choice radiogroup. */
export function DayPicker({ label, options, value, onChange }: DayPickerProps) {
  return (
    <div role="radiogroup" aria-label={label} className={s.days}>
      {options.map((o) => (
        <button
          key={o.offset}
          type="button"
          role="radio"
          aria-checked={value === o.offset}
          aria-label={o.offset < 2 ? `${o.top}, ${o.label}` : `${o.top} ${o.label}`}
          className={s.day}
          onClick={() => onChange(o.offset)}
        >
          <span className={s.dayTop}>{o.top}</span>
          <span className={s.dayLabel}>{o.label}</span>
        </button>
      ))}
    </div>
  );
}
