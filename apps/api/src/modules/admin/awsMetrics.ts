import {
  DescribeAlarmHistoryCommand,
  GetMetricDataCommand,
  type CloudWatchClient,
  type MetricDataQuery,
  type MetricDataResult,
} from '@aws-sdk/client-cloudwatch';
import { GetCostAndUsageCommand, GetCostForecastCommand, type CostExplorerClient } from '@aws-sdk/client-cost-explorer';
import type { Clock } from '../../clock';
import type { Logger } from '../../log';
import type { AwsSnapshot, CostSnapshot, LambdaHealth, LiveSystemMetrics, Traffic } from './system';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export type CloudWatchSender = Pick<CloudWatchClient, 'send'>;
export type CostExplorerSender = Pick<CostExplorerClient, 'send'>;

/** What the stack tells the API about itself (env vars and SSM; none is secret). */
export interface AwsNames {
  /** The API Lambda (its CloudWatch metrics live in the API's region). */
  functionName: string;
  /** CloudFront distribution: its metrics are only in us-east-1, with Region=Global. */
  distributionId?: string;
  mediaBucket?: string;
  /** Alarm names start with this (e.g. `circle-`). */
  alarmPrefix?: string;
}

const metric = (
  id: string,
  namespace: string,
  name: string,
  dimensions: Record<string, string>,
  stat: string,
  period: number,
): MetricDataQuery => ({
  Id: id,
  MetricStat: {
    Metric: { Namespace: namespace, MetricName: name, Dimensions: Object.entries(dimensions).map(([Name, Value]) => ({ Name, Value })) },
    Stat: stat,
    Period: period,
  },
  ReturnData: true,
});

async function metricData(cw: CloudWatchSender, queries: MetricDataQuery[], from: Date, to: Date): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  let NextToken: string | undefined;
  do {
    const page = await cw.send(new GetMetricDataCommand({ MetricDataQueries: queries, StartTime: from, EndTime: to, NextToken }));
    for (const r of (page.MetricDataResults ?? []) as MetricDataResult[]) {
      if (r.Id) out.set(r.Id, [...(out.get(r.Id) ?? []), ...(r.Values ?? [])]);
    }
    NextToken = page.NextToken;
  } while (NextToken);
  return out;
}

/** Sum of every value, or null when CloudWatch has no data points at all. */
const sumOf = (v: number[] | undefined) => (v && v.length ? v.reduce((a, b) => a + b, 0) : null);
/** The newest value (CloudWatch returns newest first by default), or null. */
const latestOf = (v: number[] | undefined) => (v && v.length ? v[0]! : null);

/** The API Lambda's errors and invocations (hourly sums) and duration p50/p95 over [from, to). */
export async function readLambdaHealth(cw: CloudWatchSender, functionName: string, from: Date, to: Date): Promise<LambdaHealth> {
  const fn = { FunctionName: functionName };
  // Percentiles over the whole window: one period as long as it (a multiple of 60 s).
  const whole = Math.max(60, Math.round((to.getTime() - from.getTime()) / 60_000) * 60);
  const values = await metricData(
    cw,
    [
      metric('errors', 'AWS/Lambda', 'Errors', fn, 'Sum', 3600),
      metric('invocations', 'AWS/Lambda', 'Invocations', fn, 'Sum', 3600),
      metric('p50', 'AWS/Lambda', 'Duration', fn, 'p50', whole),
      metric('p95', 'AWS/Lambda', 'Duration', fn, 'p95', whole),
    ],
    from,
    to,
  );
  const ms = (v: number | null) => (v === null ? null : Math.round(v));
  return {
    errors24h: sumOf(values.get('errors')) ?? 0,
    requests24h: sumOf(values.get('invocations')) ?? 0,
    medianMs: ms(latestOf(values.get('p50'))),
    p95Ms: ms(latestOf(values.get('p95'))),
  };
}

async function readTraffic(cwGlobal: CloudWatchSender, distributionId: string, from: Date, to: Date): Promise<Traffic> {
  const dist = { DistributionId: distributionId, Region: 'Global' };
  const values = await metricData(
    cwGlobal,
    [
      metric('requests', 'AWS/CloudFront', 'Requests', dist, 'Sum', 3600),
      metric('bytes', 'AWS/CloudFront', 'BytesDownloaded', dist, 'Sum', 3600),
      metric('errors', 'AWS/CloudFront', '5xxErrorRate', dist, 'Average', 86400),
      // Only with CloudFront's additional metrics turned on; otherwise no data → null.
      metric('hits', 'AWS/CloudFront', 'CacheHitRate', dist, 'Average', 86400),
    ],
    from,
    to,
  );
  return {
    requests24h: sumOf(values.get('requests')) ?? 0,
    bytes24h: sumOf(values.get('bytes')) ?? 0,
    errorRatePct: latestOf(values.get('errors')),
    cacheHitPct: latestOf(values.get('hits')),
  };
}

async function readMedia(cw: CloudWatchSender, bucket: string, to: Date): Promise<AwsSnapshot['media']> {
  // S3 storage metrics are daily, so look back a few days and take the newest.
  const values = await metricData(
    cw,
    [
      metric('bytes', 'AWS/S3', 'BucketSizeBytes', { BucketName: bucket, StorageType: 'StandardStorage' }, 'Average', 86400),
      metric('files', 'AWS/S3', 'NumberOfObjects', { BucketName: bucket, StorageType: 'AllStorageTypes' }, 'Average', 86400),
    ],
    new Date(to.getTime() - 3 * DAY_MS),
    to,
  );
  return { bytes: latestOf(values.get('bytes')), files: latestOf(values.get('files')) };
}

async function readAlerts(cw: CloudWatchSender, prefix: string, to: Date): Promise<AwsSnapshot['alerts']> {
  const out: AwsSnapshot['alerts'] = [];
  let NextToken: string | undefined;
  do {
    const page = await cw.send(
      new DescribeAlarmHistoryCommand({
        HistoryItemType: 'StateUpdate',
        StartDate: new Date(to.getTime() - 7 * DAY_MS),
        EndDate: to,
        ScanBy: 'TimestampDescending',
        NextToken,
      }),
    );
    for (const item of page.AlarmHistoryItems ?? []) {
      if (!item.AlarmName?.startsWith(prefix) || !item.Timestamp) continue;
      let state: unknown;
      try {
        state = (JSON.parse(item.HistoryData ?? '{}') as { newState?: { stateValue?: unknown } }).newState?.stateValue;
      } catch {
        state = undefined;
      }
      if (state === 'ALARM') out.push({ name: item.AlarmName, state: 'ALARM', at: item.Timestamp.toISOString() });
    }
    NextToken = page.NextToken;
  } while (NextToken);
  return out;
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Month-to-date cost (UTC month, as AWS bills) and the forecast to the month's end, in USD. */
export async function readCost(ce: CostExplorerSender, now: Date, opts: { forecast?: boolean } = {}): Promise<CostSnapshot> {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const tomorrow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const usage = await ce.send(
    new GetCostAndUsageCommand({
      TimePeriod: { Start: isoDay(monthStart), End: isoDay(tomorrow) },
      Granularity: 'MONTHLY',
      Metrics: ['UnblendedCost'],
    }),
  );
  const amounts = (usage.ResultsByTime ?? []).map((r) => Number(r.Total?.UnblendedCost?.Amount ?? 0));
  const monthUsd = amounts.reduce((a, b) => a + b, 0);
  if (opts.forecast === false) return { monthUsd, forecastUsd: null };
  if (isoDay(tomorrow) === isoDay(nextMonth)) return { monthUsd, forecastUsd: monthUsd };
  let rest: number | null = null;
  try {
    const forecast = await ce.send(
      new GetCostForecastCommand({
        TimePeriod: { Start: isoDay(tomorrow), End: isoDay(nextMonth) },
        Metric: 'UNBLENDED_COST',
        Granularity: 'MONTHLY',
      }),
    );
    rest = Number(forecast.Total?.Amount ?? 0);
  } catch {
    // New accounts have too little history to forecast: no forecast, the month so far still shows.
    rest = null;
  }
  return { monthUsd, forecastUsd: rest === null ? null : monthUsd + rest };
}

/**
 * The admin page's AWS numbers, read live (wrap in `cachedSystemMetrics`). Each part fails on
 * its own: whatever can't be read is null (logged without values), the rest still shows.
 * `cw` is in the API's region (Lambda, S3, alarms); `cwGlobal` and `ce` in us-east-1.
 */
export function createAwsSystemMetrics(deps: {
  cw: CloudWatchSender;
  cwGlobal: CloudWatchSender;
  ce: CostExplorerSender;
  names: AwsNames;
  now: Clock;
  log: Logger;
}): LiveSystemMetrics {
  const { cw, cwGlobal, ce, names, now, log } = deps;
  /** Reads one part; on failure logs it, marks the whole read incomplete and returns `fallback`. */
  function reader() {
    const failed = { any: false };
    async function attempt<T>(part: string, read: () => Promise<T>, fallback: T): Promise<T> {
      try {
        return await read();
      } catch (err) {
        log.warn({ part, errType: (err as Error)?.name }, 'admin: AWS read failed');
        failed.any = true;
        return fallback;
      }
    }
    return { attempt, failed };
  }

  return {
    async aws() {
      const { attempt, failed } = reader();
      const to = now();
      const from = new Date(to.getTime() - DAY_MS);
      const [lambda, traffic, media, alerts] = await Promise.all([
        attempt('lambda', () => readLambdaHealth(cw, names.functionName, from, to), {
          errors24h: null,
          requests24h: null,
          medianMs: null,
          p95Ms: null,
        }),
        names.distributionId
          ? attempt('cloudfront', () => readTraffic(cwGlobal, names.distributionId!, from, to), null)
          : Promise.resolve(null),
        names.mediaBucket ? attempt('s3', () => readMedia(cw, names.mediaBucket!, to), null) : Promise.resolve(null),
        names.alarmPrefix ? attempt('alarms', () => readAlerts(cw, names.alarmPrefix!, to), []) : Promise.resolve([]),
      ]);
      const value = {
        lambda,
        traffic: traffic ?? { requests24h: null, bytes24h: null, cacheHitPct: null, errorRatePct: null },
        media: media ?? { bytes: null, files: null },
        alerts,
      };
      return { value, complete: !failed.any };
    },
    async cost() {
      const { attempt, failed } = reader();
      const value = await attempt('cost', () => readCost(ce, now()), { monthUsd: null, forecastUsd: null });
      return { value, complete: !failed.any };
    },
  };
}
