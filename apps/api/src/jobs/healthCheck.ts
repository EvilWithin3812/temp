import { CloudWatchClient, PutMetricDataCommand } from '@aws-sdk/client-cloudwatch';

/** Must match the "site down" alarm in infra/lib/appStack.ts. */
export const HEALTH_NAMESPACE = 'Circle/Health';
export const HEALTH_METRIC = 'Up';
const TIMEOUT_MS = 10_000;

/**
 * "Site down" check (docs/TECH.md decision 29): GETs `<PUBLIC_ORIGIN>/api/health` through
 * CloudFront, as a phone would, and publishes `Circle/Health Up` = 1 (answered `{ ok: true }` in
 * time) or 0. The alarm fires on 0, or when this stops reporting at all.
 */
export async function checkHealth(deps: {
  url: string;
  fetch: typeof fetch;
  cloudwatch: Pick<CloudWatchClient, 'send'>;
  timeoutMs?: number;
}): Promise<0 | 1> {
  let up: 0 | 1 = 0;
  try {
    const res = await deps.fetch(deps.url, { signal: AbortSignal.timeout(deps.timeoutMs ?? TIMEOUT_MS) });
    const body = res.ok ? ((await res.json()) as { ok?: unknown }) : null;
    up = body?.ok === true ? 1 : 0;
  } catch {
    up = 0;
  }
  await deps.cloudwatch.send(
    new PutMetricDataCommand({
      Namespace: HEALTH_NAMESPACE,
      MetricData: [{ MetricName: HEALTH_METRIC, Value: up, Unit: 'Count' }],
    }),
  );
  return up;
}

/** EventBridge (every 5 minutes) → this Lambda. `HEALTH_URL` is set by the stack. */
export const handler = async (): Promise<{ up: 0 | 1 }> => {
  const url = process.env.HEALTH_URL;
  if (!url) throw new Error('HEALTH_URL is not set.');
  return { up: await checkHealth({ url, fetch, cloudwatch: new CloudWatchClient({}) }) };
};
