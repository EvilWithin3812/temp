import s from './controls.module.css';

interface SegmentedProps<T extends string> {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  /** Small and only as wide as its labels (e.g. Hot | New on the feed). Default: full width. */
  compact?: boolean;
}

export function Segmented<T extends string>({ label, options, value, onChange, compact = false }: SegmentedProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className={compact ? `${s.segmented} ${s.compact}` : s.segmented}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={s.segment}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
