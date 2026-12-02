import type { AdminOverview, AdminRange } from '@circle/shared';
import { SignupsChart } from './charts';
import { bytes, count, countOrDash, inr, percent, usd } from './figures';
import { useAdminOverview } from './hooks';
import { LoadError, Meter, Panel, RangePills, Skeleton, StatCard } from './parts';
import s from './Admin.module.css';

/** Headline numbers for the range, plus the sign-ups and active chart. */
export function OverviewTab({ range }: { range: AdminRange }) {
  const overview = useAdminOverview(range);
  return (
    <div className={s.body}>
      <RangePills value={range} />
      {overview.isPending ? <Skeleton cards={6} />
        : overview.isError ? <LoadError onRetry={() => void overview.refetch()} />
        : <OverviewBody data={overview.data} />}
    </div>
  );
}

function OverviewBody({ data }: { data: AdminOverview }) {
  const dbPct = percent(data.databaseBytes, data.databaseLimitBytes);
  return (
    <>
      <div className={s.grid}>
        <StatCard label="Accounts" value={count(data.accounts.value)} figure={data.accounts} />
        <StatCard label="New" value={count(data.newAccounts.value)} figure={data.newAccounts} />
        <StatCard label="Active" value={count(data.activeUsers.value)} figure={data.activeUsers} />
        <StatCard label="Posts" value={count(data.posts.value)} figure={data.posts} />
        <StatCard
          label="Errors 24 h"
          value={countOrDash(data.errors24h)}
          foot={data.errors24h === 0 ? <span className={s.good}>all good</span> : undefined}
        />
        <StatCard label="Database" value={bytes(data.databaseBytes)} foot={`${dbPct}% of ${bytes(data.databaseLimitBytes)}`}>
          <Meter label="Database used" pct={dbPct} warnAt={80} />
        </StatCard>
        <StatCard
          wide
          label="AWS this month"
          value={data.costUsd === null ? '—' : usd(data.costUsd)}
          aside={data.costUsd === null ? undefined : inr(data.costUsd)}
          foot={`Forecast ${data.costForecastUsd === null ? '—' : `${usd(data.costForecastUsd)} (${inr(data.costForecastUsd)})`}`}
        />
      </div>
      <Panel title="Sign-ups and active">
        <SignupsChart series={data.series} hourly={data.range === 'today'} />
      </Panel>
    </>
  );
}
