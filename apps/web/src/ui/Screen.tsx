import type { ReactNode } from 'react';
import s from './Screen.module.css';
import { cx } from '../lib/cx';

/** Page container: centered mobile column, leaves room for the floating nav. */
export function Screen({ children, nav = true }: { children: ReactNode; nav?: boolean }) {
  return <div className={cx(s.screen, !nav && s.noNav)}>{children}</div>;
}

export function TopBar({ left, title, right }: { left?: ReactNode; title?: ReactNode; right?: ReactNode }) {
  return (
    <div className={s.topBar}>
      {left}
      {title ? <div className={s.topBarTitle}>{title}</div> : <span className={s.spacer} />}
      {right}
    </div>
  );
}

export function Logo() {
  return (
    <span className={s.logo} aria-label="cirxle">
      cirxle<span className={s.logoDot}>.</span>
    </span>
  );
}

export function BigTitle({ children, subtitle }: { children: ReactNode; subtitle?: ReactNode }) {
  return (
    <>
      <h1 className={s.bigTitle}>{children}</h1>
      {subtitle && <p className={s.subtitle}>{subtitle}</p>}
    </>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <h2 className={s.sectionLabel}>{children}</h2>;
}

export function Stack({ children, as: Tag = 'div' }: { children: ReactNode; as?: 'div' | 'ul' }) {
  return <Tag className={s.stack} style={Tag === 'ul' ? { listStyle: 'none', margin: 0, padding: 0 } : undefined}>{children}</Tag>;
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className={s.empty}>{children}</div>;
}
