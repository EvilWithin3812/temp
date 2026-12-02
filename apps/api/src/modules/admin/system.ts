import type { Clock } from '../../clock';

/** The API Lambda's last 24 hours (CloudWatch). Each number is null when it can't be read. */
export interface LambdaHealth {
  errors24h: number | null;
  requests24h: number | null;
  medianMs: number | null;
  p95Ms: number | null;
}

/** CloudFront's last 24 hours. `cacheHitPct` needs CloudFront's additional metrics (else null). */
export interface Traffic {
  requests24h: number | null;
  bytes24h: number | null;
  cacheHitPct: number | null;
  errorRatePct: number | null;
}

export interface AwsSnapshot {
  lambda: LambdaHealth;
  traffic: Traffic;
  /** Media bucket size and files (S3's daily storage metrics). */
  media: { bytes: number | null; files: number | null };
  /** Circle alarms that went to ALARM in the last 7 days, newest first. */
  alerts: { name: string; state: string; at: string }[];
}

/** AWS cost so far this month and the month-end forecast, in USD. */
export interface CostSnapshot {
  monthUsd: number | null;
  forecastUsd: number | null;
}

/** Where the admin page's AWS numbers come from (CloudWatch and Cost Explorer, or nothing locally). */
export interface SystemMetrics {
  aws(): Promise<AwsSnapshot>;
  cost(): Promise<CostSnapshot>;
}

export const EMPTY_AWS: AwsSnapshot = {
  lambda: { errors24h: null, requests24h: null, medianMs: null, p95Ms: null },
  traffic: { requests24h: null, bytes24h: null, cacheHitPct: null, errorRatePct: null },
  media: { bytes: null, files: null },
  alerts: [],
};

/** Localhost and tests: no AWS, so every AWS number is null. */
export const localSystemMetrics: SystemMetrics = {
  aws: async () => EMPTY_AWS,
  cost: async () => ({ monthUsd: null, forecastUsd: null }),
};

/** AWS numbers are re-read at most every 5 minutes per Lambda; cost (it lags a day anyway) every 24 h. */
export const AWS_CACHE_MS = 5 * 60 * 1000;
export const COST_CACHE_MS = 24 * 60 * 60 * 1000;

/** One value, re-read after `ttlMs`; concurrent callers share one read. A failed read isn't kept. */
function cached<T>(read: () => Promise<T>, ttlMs: number, now: Clock): () => Promise<T> {
  let entry: { at: number; value: Promise<T> } | null = null;
  return () => {
    const t = now().getTime();
    if (entry && t - entry.at < ttlMs) return entry.value;
    const value = read();
    const mine = { at: t, value };
    entry = mine;
    value.catch(() => {
      if (entry === mine) entry = null;
    });
    return value;
  };
}

/** Caches a SystemMetrics per Lambda (module-level in the running process). */
export function cachedSystemMetrics(inner: SystemMetrics, now: Clock): SystemMetrics {
  return { aws: cached(() => inner.aws(), AWS_CACHE_MS, now), cost: cached(() => inner.cost(), COST_CACHE_MS, now) };
}
