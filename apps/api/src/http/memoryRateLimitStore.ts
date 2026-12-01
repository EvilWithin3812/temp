import type { Clock } from '../clock';
import type { RateLimitStore } from './rateLimit';

export type MemoryRateLimitStore = RateLimitStore & {
  /** Hits counted in the key's current window (0 if none). For tests. */
  hitsOf(key: string): number;
};

/** In-memory counters for unit tests. Same contract as the Postgres one. */
export function createMemoryRateLimitStore(now: Clock): MemoryRateLimitStore {
  const windows = new Map<string, { hits: number; endsAt: number }>();
  const live = (key: string, at: number) => {
    const w = windows.get(key);
    return w && w.endsAt > at ? w : null;
  };

  return {
    async hit(key, windowSec) {
      const at = now().getTime();
      const w = live(key, at) ?? { hits: 0, endsAt: at + windowSec * 1000 };
      w.hits += 1;
      windows.set(key, w);
      return { hits: w.hits, resetsInSec: Math.max(0, Math.ceil((w.endsAt - at) / 1000)) };
    },
    hitsOf(key) {
      return live(key, now().getTime())?.hits ?? 0;
    },
  };
}
