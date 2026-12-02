import type { AdminSystem } from '@circle/shared';
import { istClock, istDayKey, relativeDay } from '../../lib/istDate';
import { cx } from '../../lib/cx';
import { Card } from '../../ui';
import { bytes, count, countOrDash, inr, percent, updatedAgo, usd } from './figures';
import { useAdminSystem } from './hooks';
import { LoadError, Meter, Panel, Skeleton, StatCard } from './parts';
import s from './Admin.module.css';

type Health = 'normal' | 'errors' | 'down';

/** Site down if the health check failed; errors if any in the last 24 h; otherwise normal. */
export function healthOf(health: AdminSystem['health']): Health {
  if (!health.ok) return 'down';
  return (health.errors24h ?? 0) > 0 ? 'errors' : 'normal';
}
const HEALTH_TEXT: Record<Health, string> = {
  normal: 'All systems normal',
  errors: 'Some errors in the last 24 h',
  down: 'Site down',
};

/** "today, 9:41 pm" (IST). Times are fine here: alerts and admin visits are not about students. */
const when = (iso: string) => `${relativeDay(istDayKey(iso))}, ${istClock(iso)}`;
const ms = (n: number | null) => (n === null ? '—' : `${count(n)} ms`);
const pct = (n: number | null, digits = 1) => (n === null ? '—' : `${n.toFixed(digits).replace(/\.0+$/, '')}%`);

/** Server, storage and cost, read from AWS and the database (cached 5 minutes on the server). */
export function SystemTab() {
  const system = useAdminSystem();
  return (
    <div className={s.body}>
      {system.isPending ? <Skeleton cards={6} />
        : system.isError ? <LoadError onRetry={() => void system.refetch()} />
        : <SystemBody data={system.data} />}
    </div>
  );
}

function SystemBody({ data }: { data: AdminSystem }) {
  const health = healthOf(data.health);
  const dbPct = percent(data.database.bytes, data.database.limitBytes);
  const { cost } = data;
  return (
    <>
      <Card as="section" className={s.status} aria-label="Status">
        <span className={cx(s.dot, health === 'errors' && s.dotWarn, health === 'down' && s.dotDown)} aria-hidden="true" />
        <span className={s.statusText} role="status">{HEALTH_TEXT[health]}</span>
        <span className={s.cardNote}>updated {updatedAgo(data.fetchedAt)}</span>
      </Card>
      <div className={s.grid}>
        <StatCard label="Speed" value={ms(data.health.medianMs)} foot={`median · p95 ${ms(data.health.p95Ms)}`} />
        <StatCard
          label="Requests 24 h"
          value={countOrDash(data.health.requests24h)}
          foot={`${countOrDash(data.health.errors24h)} errors · ${countOrDash(data.health.coldStarts24h)} cold starts`}
        />
        <StatCard wide label="Traffic 24 h" value={data.traffic.bytes24h === null ? '—' : bytes(data.traffic.bytes24h)} aside={`${countOrDash(data.traffic.requests24h)} requests`}>
          <div className={s.trio}>
            <div><span className={s.trioValue}>{pct(data.traffic.cacheHitPct)}</span><span className={s.cardNote}>cache hits</span></div>
            <div><span className={s.trioValue}>{pct(data.traffic.errorRatePct, 2)}</span><span className={s.cardNote}>error rate</span></div>
          </div>
        </StatCard>
        <StatCard wide label="Database" value={bytes(data.database.bytes)} foot={`${dbPct}% of ${bytes(data.database.limitBytes)}`}>
          <Meter label="Database used" pct={dbPct} warnAt={80} />
        </StatCard>
        <StatCard
          wide
          label="Media"
          value={data.media.bytes === null ? '—' : bytes(data.media.bytes)}
          aside={data.media.files === null ? undefined : `${count(data.media.files)} files`}
        />
        <StatCard
          wide
          label="Cost this month"
          value={cost.monthUsd === null ? '—' : usd(cost.monthUsd)}
          aside={cost.monthUsd === null ? undefined : inr(cost.monthUsd)}
          foot={`Forecast ${cost.forecastUsd === null ? '—' : usd(cost.forecastUsd)} · budget ${usd(cost.budgetUsd)}`}
        >
          <Meter label="Budget used this month" pct={percent(cost.monthUsd ?? 0, cost.budgetUsd)} warnAt={80} />
        </StatCard>
      </div>
      <Panel title="Recent alerts" note="last 7 days">
        {data.alerts.length === 0 ? <p className={s.empty}>No alerts.</p> : (
          <ul className={s.list}>
            {data.alerts.map((a, i) => (
              <li key={`${a.name}-${a.at}-${i}`} className={s.line}>
                <span className={s.lineLabel}>{a.name}</span>
                <span className={s.cardNote}>{a.state} · {when(a.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel title="Admin visits">
        {data.visits.length === 0 ? <p className={s.empty}>No visits yet.</p> : (
          <ul className={s.list}>
            {data.visits.map((v, i) => (
              <li key={`${v.at}-${i}`} className={s.line}>
                <span className={s.lineLabel}>{v.name.split(/\s+/)[0]}</span>
                <span className={s.cardNote}>{when(v.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
