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

/** What the admin service reads: the AWS numbers, already cached (`cachedSystemMetrics`). */
export interface SystemMetrics {
  aws(): Promise<AwsSnapshot>;
  cost(): Promise<CostSnapshot>;
}

/** One live read. `complete` is false when a part failed and shows null in its place. */
export interface Read<T> {
  value: T;
  complete: boolean;
}

/** Where the AWS numbers come from, read live (CloudWatch and Cost Explorer, or nothing locally). */
export interface LiveSystemMetrics {
  aws(): Promise<Read<AwsSnapshot>>;
  cost(): Promise<Read<CostSnapshot>>;
}

export const EMPTY_AWS: AwsSnapshot = {
  lambda: { errors24h: null, requests24h: null, medianMs: null, p95Ms: null },
  traffic: { requests24h: null, bytes24h: null, cacheHitPct: null, errorRatePct: null },
  media: { bytes: null, files: null },
  alerts: [],
};

/** Localhost and tests: no AWS, so every AWS number is null (that is the whole answer, so complete). */
export const localSystemMetrics: LiveSystemMetrics = {
  aws: async () => ({ value: EMPTY_AWS, complete: true }),
  cost: async () => ({ value: { monthUsd: null, forecastUsd: null }, complete: true }),
};

/** AWS numbers are re-read at most every 5 minutes per Lambda; cost (it lags a day anyway) every 24 h. */
export const AWS_CACHE_MS = 5 * 60 * 1000;
export const COST_CACHE_MS = 24 * 60 * 60 * 1000;
/** A read where some part failed is tried again after a minute, not kept for the full time. */
export const RETRY_MS = 60 * 1000;

/**
 * One value, re-read after `ttlMs`; concurrent callers share one read. An incomplete read is kept
 * for `RETRY_MS` only, and a read that throws isn't kept at all.
 */
function cached<T>(read: () => Promise<Read<T>>, ttlMs: number, now: Clock): () => Promise<T> {
  let entry: { at: number; ttl: number; value: Promise<T> } | null = null;
  return () => {
    const t = now().getTime();
    if (entry && t - entry.at < entry.ttl) return entry.value;
    const live = read();
    const mine: { at: number; ttl: number; value: Promise<T> } = { at: t, ttl: ttlMs, value: live.then((r) => r.value) };
    entry = mine;
    live.then(
      (r) => {
        if (!r.complete) mine.ttl = Math.min(ttlMs, RETRY_MS);
      },
      () => {
        if (entry === mine) entry = null;
      },
    );
    return mine.value;
  };
}

/** Caches the live AWS reads per Lambda (module-level in the running process). */
export function cachedSystemMetrics(inner: LiveSystemMetrics, now: Clock): SystemMetrics {
  return { aws: cached(() => inner.aws(), AWS_CACHE_MS, now), cost: cached(() => inner.cost(), COST_CACHE_MS, now) };
}
