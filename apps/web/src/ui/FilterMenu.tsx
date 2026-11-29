import { useState, type ReactNode } from 'react';
import { ActionList } from './ActionList';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import s from './controls.module.css';

interface FilterMenuProps<T extends string> {
  /** What is being filtered ("Destination"). The sheet title and the button's accessible name. */
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}

/** Design B filter: the current choice as quiet text with a chevron; tapping opens a picker sheet. */
export function FilterMenu<T extends string>({ label, options, value, onChange }: FilterMenuProps<T>) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value) ?? options[0];
  return (
    <>
      <button
        type="button"
        className={s.filterMenu}
        aria-haspopup="dialog"
        aria-label={`${label}: ${current?.label ?? ''}`}
        onClick={() => setOpen(true)}
      >
        {current?.label}
        <Icon name="chevronDown" size={14} strokeWidth={2} />
      </button>
      <Sheet open={open} title={label} showTitle onClose={() => setOpen(false)}>
        <ActionList
          items={options.map((o) => ({
            key: o.value,
            label: o.label,
            selected: o.value === value,
            onSelect: () => {
              onChange(o.value);
              setOpen(false);
            },
          }))}
        />
      </Sheet>
    </>
  );
}

/** A row of FilterMenus, as under Explore's section tabs. */
export function FilterBar({ children }: { children: ReactNode }) {
  return <div className={s.filterBar}>{children}</div>;
}
