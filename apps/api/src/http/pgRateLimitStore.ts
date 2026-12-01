import type { Pool } from 'pg';
import type { Clock } from '../clock';
import type { RateLimitStore } from './rateLimit';

/**
 * Counters in `identity.rate_limits`, through the identity pool only. One atomic upsert: it starts
 * a window, counts inside a running one (never stretching it), or restarts an ended one.
 */
const HIT = `
  INSERT INTO identity.rate_limits AS r (key, hits, window_ends)
  VALUES ($1, 1, $3::timestamptz)
  ON CONFLICT (key) DO UPDATE SET
    hits        = CASE WHEN r.window_ends <= $2::timestamptz THEN 1 ELSE r.hits + 1 END,
    window_ends = CASE WHEN r.window_ends <= $2::timestamptz THEN $3::timestamptz ELSE r.window_ends END
  RETURNING hits, window_ends`;

export function createPgRateLimitStore(identity: Pool, now: Clock): RateLimitStore {
  return {
    async hit(key, windowSec) {
      const at = now();
      const { rows } = await identity.query<{ hits: number; window_ends: Date }>(HIT, [
        key,
        at,
        new Date(at.getTime() + windowSec * 1000),
      ]);
      const row = rows[0]!;
      return { hits: row.hits, resetsInSec: Math.max(0, Math.ceil((row.window_ends.getTime() - at.getTime()) / 1000)) };
    },
  };
}
