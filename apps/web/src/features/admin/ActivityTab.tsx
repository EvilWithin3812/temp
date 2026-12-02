import { useState } from 'react';
import { flairLabel, STAT_SECTIONS, type AdminActivity, type AdminRange, type StatMetric, type StatSection } from '@circle/shared';
import { HeatMap, RankBars, Sparkline } from './charts';
import { count } from './figures';
import { useAdminActivity } from './hooks';
import { Delta, LoadError, Panel, RangePills, Skeleton } from './parts';
import s from './Admin.module.css';

const SECTION_LABELS: Record<StatSection, string> = { people: 'People', feed: 'Feed', explore: 'Explore', dms: 'DMs', usage: 'Usage' };

/**
 * What people did, as totals only (never who): every registered counter by section, top flairs,
 * busiest hours and the most used features. A new counter in the registry shows up here by itself.
 */
export function ActivityTab({ range }: { range: AdminRange }) {
  const activity = useAdminActivity(range);
  return (
    <div className={s.body}>
      <RangePills value={range} />
      {activity.isPending ? <Skeleton cards={4} />
        : activity.isError ? <LoadError onRetry={() => void activity.refetch()} />
        : <ActivityBody data={activity.data} />}
    </div>
  );
}

function ActivityBody({ data }: { data: AdminActivity }) {
  const [open, setOpen] = useState<StatMetric | null>(null);
  const sections = STAT_SECTIONS
    .map((section) => ({ section, rows: data.totals.filter((t) => t.section === section) }))
    .filter((g) => g.rows.length > 0);
  return (
    <>
      <Panel title="Totals">
        {sections.map(({ section, rows }) => (
          <div key={section}>
            <h3 className={s.group}>{SECTION_LABELS[section]}</h3>
            <ul className={s.list} style={{ marginTop: 0 }}>
              {rows.map((row) => {
                const expanded = open === row.metric;
                return (
                  <li key={row.metric}>
                    <button type="button" className={s.line} aria-expanded={expanded} onClick={() => setOpen(expanded ? null : row.metric)}>
                      <span className={s.lineLabel}>{row.label}</span>
                      <span className={s.lineValue}>
                        {count(row.value)}
                        <Delta figure={row} />
                      </span>
                    </button>
                    {expanded && (
                      <div className={s.spark}>
                        <Sparkline label={row.label} points={data.series[row.metric] ?? []} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </Panel>
      <Panel title="Top flairs">
        <RankBars label="Posts by flair" items={data.flairs.map((f) => ({ key: f.flair, label: flairLabel(f.flair), n: f.n }))} />
      </Panel>
      <Panel title="Busiest hours" note="India time">
        <HeatMap heat={data.heat} />
      </Panel>
      <Panel title="Most used">
        <RankBars label="Most used features" items={data.features.map((f) => ({ key: f.metric, label: f.label, n: f.n }))} />
      </Panel>
    </>
  );
}
