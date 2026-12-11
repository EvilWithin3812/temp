import { DescribeAlarmHistoryCommand, GetMetricDataCommand, type MetricDataQuery } from '@aws-sdk/client-cloudwatch';
import { GetCostAndUsageCommand, GetCostForecastCommand } from '@aws-sdk/client-cost-explorer';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../log';
import { createAwsSystemMetrics, readCost, type CloudWatchSender, type CostExplorerSender } from './awsMetrics';
import { createMemoryAdminRepository } from './repository';
import { AWS_CACHE_MS, cachedSystemMetrics, COST_CACHE_MS, localSystemMetrics, RETRY_MS, withStoredCost } from './system';

const NOW = new Date('2026-12-15T10:00:00Z');

/** A fake CloudWatch: answers GetMetricData by query id from `values`, records every command. */
function fakeCloudWatch(values: Record<string, number[]>, alarms: unknown[] = []) {
  const commands: unknown[] = [];
  const cw = {
    send: vi.fn(async (command: unknown) => {
      commands.push(command);
      if (command instanceof GetMetricDataCommand) {
        const queries = command.input.MetricDataQueries ?? [];
        return { MetricDataResults: queries.map((q: MetricDataQuery) => ({ Id: q.Id, Values: values[q.Id!] ?? [] })) };
      }
      if (command instanceof DescribeAlarmHistoryCommand) return { AlarmHistoryItems: alarms };
      throw new Error('unexpected command');
    }),
  };
  return { cw: cw as unknown as CloudWatchSender, commands, send: cw.send };
}

function fakeCostExplorer(mtd: string, forecast: string | Error = '3.50') {
  const send = vi.fn(async (command: unknown) => {
    if (command instanceof GetCostAndUsageCommand) return { ResultsByTime: [{ Total: { UnblendedCost: { Amount: mtd, Unit: 'USD' } } }] };
    if (command instanceof GetCostForecastCommand) {
      if (forecast instanceof Error) throw forecast;
      return { Total: { Amount: forecast, Unit: 'USD' } };
    }
    throw new Error('unexpected command');
  });
  return { ce: { send } as unknown as CostExplorerSender, send };
}

const metricsOf = (commands: unknown[]) =>
  commands
    .filter((c): c is GetMetricDataCommand => c instanceof GetMetricDataCommand)
    .flatMap((c) => c.input.MetricDataQueries ?? [])
    .map((q) => ({
      id: q.Id,
      namespace: q.MetricStat?.Metric?.Namespace,
      name: q.MetricStat?.Metric?.MetricName,
      dims: Object.fromEntries((q.MetricStat?.Metric?.Dimensions ?? []).map((d) => [d.Name, d.Value])),
      stat: q.MetricStat?.Stat,
    }));

function setup(opts: { regional?: Record<string, number[]>; global?: Record<string, number[]>; alarms?: unknown[] } = {}) {
  const regional = fakeCloudWatch(opts.regional ?? {}, opts.alarms);
  const global = fakeCloudWatch(opts.global ?? {});
  const cost = fakeCostExplorer('1.25');
  const lines: string[] = [];
  const metrics = createAwsSystemMetrics({
    cw: regional.cw,
    cwGlobal: global.cw,
    ce: cost.ce,
    names: { functionName: 'CircleApp-Api', distributionId: 'E123', mediaBucket: 'media-bucket', alarmPrefix: 'circle-' },
    now: () => NOW,
    log: createLogger('info', { write: (l: string) => void lines.push(l) }),
  });
  return { metrics, regional, global, cost, lines };
}

describe('admin AWS numbers', () => {
  it('asks the API region for Lambda and S3, and us-east-1 (Region=Global) for CloudFront', async () => {
    const { metrics, regional, global } = setup({
      regional: { errors: [2, 1], invocations: [100, 50], p50: [41.6], p95: [180.2], bytes: [5e8, 4e8], files: [1200] },
      global: { requests: [300, 200], bytes: [1e6], errors: [0.4], hits: [] },
    });
    const { value: aws, complete } = await metrics.aws();
    expect(complete).toBe(true);
    expect(aws.lambda).toEqual({ errors24h: 3, requests24h: 150, medianMs: 42, p95Ms: 180 });
    expect(aws.traffic).toEqual({ requests24h: 500, bytes24h: 1e6, errorRatePct: 0.4, cacheHitPct: null });
    expect(aws.media).toEqual({ bytes: 5e8, files: 1200 });

    const asked = metricsOf(regional.commands);
    expect(asked).toEqual(
      expect.arrayContaining([
        { id: 'errors', namespace: 'AWS/Lambda', name: 'Errors', dims: { FunctionName: 'CircleApp-Api' }, stat: 'Sum' },
        { id: 'invocations', namespace: 'AWS/Lambda', name: 'Invocations', dims: { FunctionName: 'CircleApp-Api' }, stat: 'Sum' },
        { id: 'p50', namespace: 'AWS/Lambda', name: 'Duration', dims: { FunctionName: 'CircleApp-Api' }, stat: 'p50' },
        { id: 'p95', namespace: 'AWS/Lambda', name: 'Duration', dims: { FunctionName: 'CircleApp-Api' }, stat: 'p95' },
        { id: 'bytes', namespace: 'AWS/S3', name: 'BucketSizeBytes', dims: { BucketName: 'media-bucket', StorageType: 'StandardStorage' }, stat: 'Average' },
        { id: 'files', namespace: 'AWS/S3', name: 'NumberOfObjects', dims: { BucketName: 'media-bucket', StorageType: 'AllStorageTypes' }, stat: 'Average' },
      ]),
    );
    expect(asked.some((q) => q.namespace === 'AWS/CloudFront')).toBe(false);
    const cf = metricsOf(global.commands);
    expect(cf.map((q) => q.name).sort()).toEqual(['5xxErrorRate', 'BytesDownloaded', 'CacheHitRate', 'Requests']);
    for (const q of cf) expect(q).toMatchObject({ namespace: 'AWS/CloudFront', dims: { DistributionId: 'E123', Region: 'Global' } });
  });

  it('lists only Circle alarms that went to ALARM in the last 7 days', async () => {
    const at = new Date('2026-12-14T08:00:00Z');
    const item = (name: string, state: string) => ({
      AlarmName: name,
      Timestamp: at,
      HistoryItemType: 'StateUpdate',
      HistoryData: JSON.stringify({ newState: { stateValue: state } }),
    });
    const { metrics, regional } = setup({
      alarms: [item('circle-site-down', 'ALARM'), item('circle-site-down', 'OK'), item('other-alarm', 'ALARM'), { AlarmName: 'circle-x', Timestamp: at, HistoryData: 'not json' }],
    });
    expect((await metrics.aws()).value.alerts).toEqual([{ name: 'circle-site-down', state: 'ALARM', at: at.toISOString() }]);
    const history = regional.commands.find((c) => c instanceof DescribeAlarmHistoryCommand) as DescribeAlarmHistoryCommand;
    expect(history.input).toMatchObject({ HistoryItemType: 'StateUpdate', EndDate: NOW, StartDate: new Date('2026-12-08T10:00:00Z') });
  });

  it('a part that fails is null (logged without its message); the rest still shows', async () => {
    const { metrics, global, lines } = setup({ regional: { errors: [1], invocations: [10] } });
    global.send.mockRejectedValue(Object.assign(new Error('AccessDenied for arn:aws:iam::123456789012'), { name: 'AccessDeniedException' }));
    const { value: aws, complete } = await metrics.aws();
    expect(complete).toBe(false);
    expect(aws.traffic).toEqual({ requests24h: null, bytes24h: null, cacheHitPct: null, errorRatePct: null });
    expect(aws.lambda.errors24h).toBe(1);
    expect(lines.join('')).toContain('AccessDeniedException');
    expect(lines.join('')).not.toContain('123456789012');
  });

  it('no data at all means 0 for counts, null for percentiles and storage', async () => {
    const { value: aws } = await setup().metrics.aws();
    expect(aws.lambda).toEqual({ errors24h: 0, requests24h: 0, medianMs: null, p95Ms: null });
    expect(aws.media).toEqual({ bytes: null, files: null });
  });

  it('cost: month to date and the forecast to month end (UTC month, as AWS bills)', async () => {
    const { ce, send } = fakeCostExplorer('2.10', '1.40');
    expect(await readCost(ce, NOW)).toEqual({ monthUsd: 2.1, forecastUsd: 3.5 });
    const usage = send.mock.calls.map(([c]) => c).find((c) => c instanceof GetCostAndUsageCommand) as GetCostAndUsageCommand;
    expect(usage.input.TimePeriod).toEqual({ Start: '2026-12-01', End: '2026-12-16' });
    const forecast = send.mock.calls.map(([c]) => c).find((c) => c instanceof GetCostForecastCommand) as GetCostForecastCommand;
    expect(forecast.input.TimePeriod).toEqual({ Start: '2026-12-16', End: '2027-01-01' });
  });

  it('cost: no forecast when AWS has too little history, and none on the last day of the month', async () => {
    expect(await readCost(fakeCostExplorer('2.10', new Error('DataUnavailable')).ce, NOW)).toEqual({ monthUsd: 2.1, forecastUsd: null });
    const lastDay = fakeCostExplorer('4.00');
    expect(await readCost(lastDay.ce, new Date('2026-12-31T12:00:00Z'))).toEqual({ monthUsd: 4, forecastUsd: 4 });
    expect(lastDay.send).toHaveBeenCalledTimes(1);
    const noForecast = fakeCostExplorer('2.10');
    expect(await readCost(noForecast.ce, NOW, { forecast: false })).toEqual({ monthUsd: 2.1, forecastUsd: null });
    expect(noForecast.send).toHaveBeenCalledTimes(1);
  });
});

describe('admin AWS cache', () => {
  it('reads AWS and the (shared) cost at most every 5 minutes per server', async () => {
    let t = NOW.getTime();
    const inner = { aws: vi.fn(localSystemMetrics.aws), cost: vi.fn(localSystemMetrics.cost) };
    const cached = cachedSystemMetrics(inner, () => new Date(t));
    await Promise.all([cached.aws(), cached.aws(), cached.cost()]);
    expect(inner.aws).toHaveBeenCalledTimes(1);
    t += AWS_CACHE_MS - 1;
    await cached.aws();
    expect(inner.aws).toHaveBeenCalledTimes(1);
    t += 1;
    await cached.aws();
    expect(inner.aws).toHaveBeenCalledTimes(2);
    t = NOW.getTime() + AWS_CACHE_MS - 1;
    await cached.cost();
    expect(inner.cost).toHaveBeenCalledTimes(1);
    t = NOW.getTime() + AWS_CACHE_MS;
    await cached.cost();
    expect(inner.cost).toHaveBeenCalledTimes(2);
  });

  it('does not keep a read that throws', async () => {
    const inner = { aws: vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(await localSystemMetrics.aws()), cost: localSystemMetrics.cost };
    const cached = cachedSystemMetrics(inner, () => NOW);
    await expect(cached.aws()).rejects.toThrow();
    await expect(cached.aws()).resolves.toBeDefined();
    expect(inner.aws).toHaveBeenCalledTimes(2);
  });

  it('keeps a read where a part failed for a minute only (cost too, not 24 hours)', async () => {
    let t = NOW.getTime();
    const failed = { value: { monthUsd: null, forecastUsd: null }, complete: false };
    const inner = { aws: localSystemMetrics.aws, cost: vi.fn().mockResolvedValueOnce(failed).mockResolvedValue({ value: { monthUsd: 2, forecastUsd: 3 }, complete: true }) };
    const cached = cachedSystemMetrics(inner, () => new Date(t));
    expect(await cached.cost()).toEqual({ monthUsd: null, forecastUsd: null });
    t += RETRY_MS - 1;
    await cached.cost();
    expect(inner.cost).toHaveBeenCalledTimes(1);
    t += 1;
    expect(await cached.cost()).toEqual({ monthUsd: 2, forecastUsd: 3 });
    t += RETRY_MS;
    await cached.cost();
    expect(inner.cost).toHaveBeenCalledTimes(2);
  });
});

describe('admin AWS cost shared by every server', () => {
  it('one Cost Explorer read for concurrent visits, then none until 24 h later', async () => {
    let t = NOW.getTime();
    const cost = vi.fn(async () => ({ value: { monthUsd: 1, forecastUsd: 2 }, complete: true }));
    const shared = withStoredCost({ aws: localSystemMetrics.aws, cost }, createMemoryAdminRepository(), () => new Date(t));
    await Promise.all([shared.cost(), shared.cost(), shared.cost()]);
    expect(cost).toHaveBeenCalledTimes(1);
    t += COST_CACHE_MS - 1;
    await shared.cost();
    expect(cost).toHaveBeenCalledTimes(1);
    t += 1;
    await shared.cost();
    expect(cost).toHaveBeenCalledTimes(2);
  });
});
