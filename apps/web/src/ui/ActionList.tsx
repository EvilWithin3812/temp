import type { ReactNode } from 'react';
import { Icon } from './Icon';
import s from './ActionList.module.css';
import { cx } from '../lib/cx';

export interface ActionItem {
  key: string;
  label: ReactNode;
  hint?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  selected?: boolean;
}

/** Vertical list of actions or options, used inside sheets (••• menus, pickers). */
export function ActionList({ items }: { items: ActionItem[] }) {
  return (
    <div className={s.list}>
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          className={cx(s.item, it.danger && s.danger, it.selected && s.selected)}
          aria-pressed={it.selected ?? undefined}
          onClick={it.onSelect}
        >
          <span className={s.text}>
            {it.label}
            {it.hint && <span className={s.hint}>{it.hint}</span>}
          </span>
          {it.selected && <Icon name="check" size={18} strokeWidth={2.4} style={{ color: 'var(--cobalt)' }} />}
        </button>
      ))}
    </div>
  );
}
