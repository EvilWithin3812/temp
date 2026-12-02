import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import type { AdminRange, Figure } from '@circle/shared';
import { Button, Card, ChipGroup } from '../../ui';
import { cx } from '../../lib/cx';
import { DEFAULT_RANGE, RANGE_OPTIONS } from './adminUrl';
import { change, changeLabel, changeText } from './figures';
import s from './Admin.module.css';

/** Today · 7d · 30d · 6m · All, kept in the URL (`?range=`, default 7d). */
export function RangePills({ value }: { value: AdminRange }) {
  const [, setParams] = useSearchParams();
  return (
    <ChipGroup
      label="Range"
      options={RANGE_OPTIONS}
      value={value}
      scroll
      onChange={(range) => setParams(range === DEFAULT_RANGE ? {} : { range }, { replace: true })}
    />
  );
}

/** ▲ green / ▼ red against the previous period; "—" when it was 0; nothing without one. */
export function Delta({ figure }: { figure: Figure }) {
  const c = change(figure);
  if (c.kind === 'none') return null;
  return (
    <span className={cx(s.delta, c.kind === 'up' && s.up, c.kind === 'down' && s.down)}>
      <span aria-hidden="true">{changeText(c)}</span>
      <span className="visually-hidden">{changeLabel(c)}</span>
    </span>
  );
}

interface StatCardProps {
  label: string;
  value: ReactNode;
  /** Small text after the value (e.g. "≈ ₹156"). */
  aside?: ReactNode;
  figure?: Figure;
  foot?: ReactNode;
  wide?: boolean;
  children?: ReactNode;
}

export function StatCard({ label, value, aside, figure, foot, wide, children }: StatCardProps) {
  return (
    <Card as="section" className={cx(s.stat, wide && s.wide)} aria-label={label}>
      <div className={s.statLabel}>{label}</div>
      <div className={s.statValue}>
        {value}
        {aside && <span className={s.statAside}>{aside}</span>}
      </div>
      {(figure || foot) && (
        <div className={s.statFoot}>
          {figure && <Delta figure={figure} />}
          {foot}
        </div>
      )}
      {children}
    </Card>
  );
}

/** A titled card (charts, lists). */
export function Panel({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <Card as="section" aria-label={title}>
      <div className={s.cardHead}>
        <h2 className={s.cardTitle}>{title}</h2>
        {note && <span className={s.cardNote}>{note}</span>}
      </div>
      {children}
    </Card>
  );
}

/** A thin bar showing how full something is (database, budget, returning users). */
export function Meter({ label, pct, warnAt }: { label: string; pct: number; warnAt?: number }) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div className={s.meter} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={clamped}>
      <div className={cx(s.meterFill, warnAt !== undefined && pct >= warnAt && s.meterWarn)} style={{ width: `${clamped}%` }} />
    </div>
  );
}

/** Loading: grey placeholder cards in the shape of what's coming. */
export function Skeleton({ cards = 4 }: { cards?: number }) {
  return (
    <div className={s.grid} aria-busy="true" aria-label="Loading">
      {Array.from({ length: cards }, (_, i) => (
        <Card key={i} className={cx(s.stat, s.skel)} aria-hidden="true">
          <div className={s.skelLine} style={{ width: '50%' }} />
          <div className={s.skelLine} style={{ width: '70%', height: 20 }} />
        </Card>
      ))}
    </div>
  );
}

/** A calm inline error with a retry. */
export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <Card className={s.error} role="alert">
      <span>Couldn't load these numbers.</span>
      <Button variant="secondary" size="sm" onClick={onRetry}>Retry</Button>
    </Card>
  );
}
