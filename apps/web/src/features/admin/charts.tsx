import type { AdminOverview } from '@circle/shared';
import { dayMonth, hourLabel, istDayKey, istHour, WEEKDAY_LABELS } from '../../lib/istDate';
import { busiest, count, HEAT_LEVELS, heatLevels } from './figures';
import s from './Admin.module.css';

/**
 * Small hand-drawn SVG charts (no chart library). Each is one `role="img"` with a spoken summary;
 * the drawing itself is hidden from screen readers. They stretch to the card's width.
 */

/** A bucket's label: "2 Dec" for days, "9 pm" for the hours of Today. */
const bucketLabel = (iso: string, hourly: boolean) => (hourly ? hourLabel(istHour(iso)) : dayMonth(istDayKey(iso)));

const W = 300;
const H = 120;

/** Sign-ups as bars (the latest bucket in ink), active users as a thin line, each on its own scale. */
export function SignupsChart({ series, hourly }: { series: AdminOverview['series']; hourly: boolean }) {
  if (series.length === 0) return <p className={s.empty}>No data for this range yet.</p>;
  const step = W / series.length;
  const barW = Math.max(1, step * 0.62);
  const maxS = Math.max(1, ...series.map((p) => p.signups));
  const maxA = Math.max(1, ...series.map((p) => p.active));
  const y = (v: number, max: number) => H - (v / max) * (H - 6);
  const line = series.map((p, i) => `${(i * step + step / 2).toFixed(2)},${y(p.active, maxA).toFixed(2)}`).join(' ');
  const first = bucketLabel(series[0]!.at, hourly);
  const last = bucketLabel(series[series.length - 1]!.at, hourly);
  const signups = series.reduce((n, p) => n + p.signups, 0);
  const summary = `Sign-ups and active users, ${first} to ${last}: ${count(signups)} sign-ups in total, active users peaked at ${count(maxA)}.`;
  return (
    <div className={s.chart}>
      <svg className={s.chartSvg} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={summary}>
        <line x1={0} x2={W} y1={H} y2={H} stroke="var(--hairline)" vectorEffect="non-scaling-stroke" />
        {series.map((p, i) => {
          const h = (p.signups / maxS) * (H - 6);
          return (
            <rect
              key={p.at}
              x={i * step + (step - barW) / 2}
              y={H - h}
              width={barW}
              height={h}
              rx={Math.min(2, barW / 2)}
              fill={i === series.length - 1 ? 'var(--ink)' : '#cfcdc7'}
            />
          );
        })}
        <polyline points={line} fill="none" stroke="var(--cobalt)" strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className={s.axis} aria-hidden="true">
        <span>{first}</span>
        <span>{last}</span>
      </div>
      <div className={s.legend} aria-hidden="true">
        <span className={s.key}><span className={s.keyBar} />Sign-ups</span>
        <span className={s.key}><span className={s.keyLine} />Active</span>
      </div>
    </div>
  );
}

/** A tiny line for one metric's history. */
export function Sparkline({ label, points }: { label: string; points: Array<{ at: string; n: number }> }) {
  if (points.length < 2) return <p className={s.empty}>Not enough history yet.</p>;
  const max = Math.max(1, ...points.map((p) => p.n));
  const min = Math.min(...points.map((p) => p.n));
  const sw = 100;
  const sh = 30;
  const d = points.map((p, i) => `${((i / (points.length - 1)) * sw).toFixed(2)},${(sh - (p.n / max) * (sh - 2) - 1).toFixed(2)}`).join(' ');
  return (
    <svg className={s.sparkSvg} viewBox={`0 0 ${sw} ${sh}`} preserveAspectRatio="none" role="img" aria-label={`${label} over the range: low ${count(min)}, high ${count(max)}.`}>
      <polyline points={d} fill="none" stroke="var(--ink)" strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Hour labels under the heat map: at midnight, noon and 10 pm. */
const HEAT_HOURS = [0, 12, 22];

/** Busiest hours: 7 rows (Mon–Sun) × 24 hours, IST, 5 shades of ink by quintile. */
export function HeatMap({ heat }: { heat: number[][] }) {
  const levels = heatLevels(heat);
  const top = busiest(heat);
  const summary = top
    ? `Activity by weekday and hour, India time. Busiest: ${WEEKDAY_LABELS[top.day]} around ${hourLabel(top.hour)}.`
    : 'Activity by weekday and hour, India time. No activity yet.';
  return (
    <div role="img" aria-label={summary}>
      <div className={s.heat} aria-hidden="true">
        {levels.map((row, day) => [
          <span key={`d${day}`} className={s.heatDay}>{WEEKDAY_LABELS[day]}</span>,
          ...row.map((level, hour) => <span key={`${day}-${hour}`} className={s.heatCell} data-heat-cell="" data-level={level} />),
        ])}
        <div className={s.heatHours}>
          {HEAT_HOURS.map((h) => <span key={h} style={{ left: `${(h / 24) * 100}%` }}>{hourLabel(h)}</span>)}
        </div>
      </div>
      <div className={s.heatLegend} aria-hidden="true">
        <span>less</span>
        {Array.from({ length: HEAT_LEVELS }, (_, l) => <span key={l} className={s.heatCell} data-level={l} />)}
        <span>more</span>
      </div>
    </div>
  );
}

/** Ranked horizontal bars (most used features, top flairs). Items come ranked. */
export function RankBars({ label, items }: { label: string; items: Array<{ key: string; label: string; n: number }> }) {
  if (items.length === 0) return <p className={s.empty}>Nothing yet.</p>;
  const max = Math.max(1, ...items.map((i) => i.n));
  return (
    <ol className={s.list} aria-label={label} style={{ listStyle: 'none' }}>
      {items.map((it) => (
        <li key={it.key} className={s.rank}>
          <span>{it.label}</span>
          <span className={s.lineValue}>{count(it.n)}</span>
          <span className={s.rankBar} aria-hidden="true"><span className={s.rankFill} style={{ display: 'block', width: `${(it.n / max) * 100}%` }} /></span>
        </li>
      ))}
    </ol>
  );
}
