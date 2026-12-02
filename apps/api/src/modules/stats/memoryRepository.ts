import { campusDay, campusDayStart, campusHour, campusWeekday } from '../../campusTime';
import type { SeriesPoint, StatsRepository } from './types';

type Row = { metric: string; hour: Date; flair: string; n: number };

/** In-memory `stats.counts` for unit tests. Same contract as the Postgres one. */
export function createMemoryStatsRepository(): StatsRepository {
  const rows = new Map<string, Row>();
  const inRange = (from: Date, to: Date) => [...rows.values()].filter((r) => r.hour >= from && r.hour < to);

  return {
    async increment(metric, hour, flair, n) {
      const key = `${metric}|${hour.toISOString()}|${flair}`;
      const row = rows.get(key);
      if (row) row.n += n;
      else rows.set(key, { metric, hour, flair, n });
    },

    async totals(from, to) {
      const out = new Map<string, number>();
      for (const r of inRange(from, to)) out.set(r.metric, (out.get(r.metric) ?? 0) + r.n);
      return out;
    },

    async series(from, to, bucket) {
      const sums = new Map<string, SeriesPoint>();
      for (const r of inRange(from, to)) {
        const at = bucket === 'hour' ? r.hour : campusDayStart(campusDay(r.hour));
        const key = `${r.metric}|${at.toISOString()}`;
        const p = sums.get(key);
        if (p) p.n += r.n;
        else sums.set(key, { metric: r.metric, at, n: r.n });
      }
      return [...sums.values()].sort((a, b) => a.at.getTime() - b.at.getTime() || a.metric.localeCompare(b.metric));
    },

    async flairs(metric, from, to) {
      const sums = new Map<string, number>();
      for (const r of inRange(from, to)) {
        if (r.metric === metric && r.flair !== '') sums.set(r.flair, (sums.get(r.flair) ?? 0) + r.n);
      }
      return [...sums].map(([flair, n]) => ({ flair, n })).sort((a, b) => b.n - a.n || a.flair.localeCompare(b.flair));
    },

    async heat(from, to, metrics) {
      const wanted = new Set(metrics);
      const sums = new Map<string, { weekday: number; hour: number; n: number }>();
      for (const r of inRange(from, to)) {
        if (!wanted.has(r.metric)) continue;
        const weekday = campusWeekday(r.hour);
        const hour = campusHour(r.hour);
        const key = `${weekday}:${hour}`;
        const cell = sums.get(key);
        if (cell) cell.n += r.n;
        else sums.set(key, { weekday, hour, n: r.n });
      }
      return [...sums.values()];
    },

    async firstHour() {
      let first: Date | null = null;
      for (const r of rows.values()) if (!first || r.hour < first) first = r.hour;
      return first;
    },
  };
}
