import { STAT_METRICS, type StatMetric } from '@circle/shared';
import { campusHourStart } from '../../campusTime';
import type { Clock } from '../../clock';
import type { Logger } from '../../log';
import type { CountOptions, StatsCounter, StatsRepository } from './types';

/** A flair given for a metric that isn't split by flair: a bug at the call site. */
export class FlairNotAllowed extends Error {
  constructor(readonly metric: StatMetric) {
    super(`Metric ${metric} can't be split by flair.`);
    this.name = 'FlairNotAllowed';
  }
}

/**
 * The counter behind every `stats.count(...)` (docs/TECH.md decision 29). Privacy: it stores the
 * metric, the campus hour and (feed posts only) the flair: never who.
 * `strict` (development and tests): a flair on a metric not registered `byFlair` throws, so the
 * bug shows up at once. In production the flair is dropped and the event still counted.
 */
export function createStatsCounter(deps: { repo: StatsRepository; now: Clock; log: Logger; strict: boolean }): StatsCounter {
  const { repo, now, log, strict } = deps;
  return {
    async count<M extends StatMetric>(metric: M, opts: CountOptions<M> = {} as CountOptions<M>) {
      const n = opts.n ?? 1;
      if (!Number.isInteger(n) || n < 1) return;
      let flair: string = opts.flair ?? '';
      if (flair && !('byFlair' in STAT_METRICS[metric])) {
        if (strict) throw new FlairNotAllowed(metric);
        log.warn({ metric }, 'stats: flair dropped (metric is not split by flair)');
        flair = '';
      }
      try {
        await repo.increment(metric, campusHourStart(now()), flair, n);
      } catch (err) {
        // Never fails the action being counted. The metric name only: no ids, no values.
        log.warn({ metric, errType: (err as Error)?.name }, 'stats: count failed');
      }
    },
  };
}
