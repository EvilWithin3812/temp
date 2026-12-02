import type { Pool } from 'pg';
import { STATS_TIME_ZONE } from '@circle/shared';
import type { StatsRepository } from './types';

/** IST, the one zone every day and hour on the admin page uses. A constant, never user input. */
const TZ = `'${STATS_TIME_ZONE}'`;

/**
 * `stats.counts` on Postgres. Takes a plain pool (never a unit of work), so a count never joins,
 * and can never abort, the transaction of the action it counts. Either app role may use it.
 */
export function createPgStatsRepository(pool: Pool): StatsRepository {
  return {
    async increment(metric, hour, flair, n) {
      await pool.query(
        `INSERT INTO stats.counts (metric, hour, flair, n) VALUES ($1, $2, $3, $4)
         ON CONFLICT (metric, hour, flair) DO UPDATE SET n = stats.counts.n + EXCLUDED.n`,
        [metric, hour, flair, n],
      );
    },

    async totals(from, to) {
      const { rows } = await pool.query<{ metric: string; n: string }>(
        'SELECT metric, sum(n) AS n FROM stats.counts WHERE hour >= $1 AND hour < $2 GROUP BY metric',
        [from, to],
      );
      return new Map(rows.map((r) => [r.metric, Number(r.n)]));
    },

    async series(from, to, bucket) {
      const at = bucket === 'hour' ? 'hour' : `date_trunc('day', hour AT TIME ZONE ${TZ}) AT TIME ZONE ${TZ}`;
      const { rows } = await pool.query<{ metric: string; at: Date; n: string }>(
        `SELECT metric, ${at} AS at, sum(n) AS n FROM stats.counts
         WHERE hour >= $1 AND hour < $2 GROUP BY 1, 2 ORDER BY 2, 1`,
        [from, to],
      );
      return rows.map((r) => ({ metric: r.metric, at: r.at, n: Number(r.n) }));
    },

    async flairs(metric, from, to) {
      const { rows } = await pool.query<{ flair: string; n: string }>(
        `SELECT flair, sum(n) AS n FROM stats.counts
         WHERE metric = $1 AND hour >= $2 AND hour < $3 AND flair <> '' GROUP BY flair ORDER BY 2 DESC, 1`,
        [metric, from, to],
      );
      return rows.map((r) => ({ flair: r.flair, n: Number(r.n) }));
    },

    async heat(from, to, metrics) {
      const { rows } = await pool.query<{ weekday: number; hour: number; n: string }>(
        `SELECT extract(isodow FROM hour AT TIME ZONE ${TZ})::int - 1 AS weekday,
                extract(hour FROM hour AT TIME ZONE ${TZ})::int AS hour,
                sum(n) AS n
         FROM stats.counts WHERE hour >= $1 AND hour < $2 AND metric = ANY($3::text[]) GROUP BY 1, 2`,
        [from, to, metrics],
      );
      return rows.map((r) => ({ weekday: r.weekday, hour: r.hour, n: Number(r.n) }));
    },

    async firstHour() {
      const { rows } = await pool.query<{ first: Date | null }>('SELECT min(hour) AS first FROM stats.counts');
      return rows[0]?.first ?? null;
    },
  };
}
