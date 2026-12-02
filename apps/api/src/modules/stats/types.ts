import type { FlairId, STAT_METRICS, StatMetric } from '@circle/shared';

/** Metrics whose registry entry allows a split by flair (feed content only). */
export type FlairMetric = {
  [K in StatMetric]: (typeof STAT_METRICS)[K] extends { byFlair: true } ? K : never;
}[StatMetric];

/**
 * `flair` only for metrics registered with `byFlair` (a type error elsewhere, and refused at
 * runtime too). `n` counts several events at once (e.g. the photos of one post); default 1.
 */
export type CountOptions<M extends StatMetric> = { n?: number } & (M extends FlairMetric ? { flair?: FlairId } : { flair?: never });

/**
 * The port every module counts through: +1 (or `n`) on `metric` for the current campus hour.
 * Never throws for a storage failure (it is logged and dropped), so counting can never break the
 * action it counts. Call it after the action has succeeded (after its transaction commits).
 */
export interface StatsCounter {
  count<M extends StatMetric>(metric: M, opts?: CountOptions<M>): Promise<void>;
}

/** One series point: the bucket's start (an IST hour or IST midnight) and its sum. */
export interface SeriesPoint {
  metric: string;
  at: Date;
  n: number;
}

/** What the admin page and the daily report read. Sums only; there is nothing else to read. */
export interface StatsReader {
  /** metric → sum over hours in [from, to). Metrics with no rows are absent. */
  totals(from: Date, to: Date): Promise<Map<string, number>>;
  /** Sums per metric per bucket (IST hour or IST day) in [from, to); empty buckets are absent. */
  series(from: Date, to: Date, bucket: 'hour' | 'day'): Promise<SeriesPoint[]>;
  /** A flair-split metric's sums per flair in [from, to). */
  flairs(metric: FlairMetric, from: Date, to: Date): Promise<{ flair: string; n: number }[]>;
  /** Sums of `metrics` by IST weekday (0 = Monday) and hour (0..23) in [from, to). */
  heat(from: Date, to: Date, metrics: readonly string[]): Promise<{ weekday: number; hour: number; n: number }[]>;
  /** The earliest hour with any count, or null when there is none. */
  firstHour(): Promise<Date | null>;
}

/** Storage for `stats.counts` (Postgres, either app role; or memory). */
export interface StatsRepository extends StatsReader {
  /** Adds `n` to (metric, hour, flair), creating the row. `flair` is '' when not split. */
  increment(metric: StatMetric, hour: Date, flair: string, n: number): Promise<void>;
}
