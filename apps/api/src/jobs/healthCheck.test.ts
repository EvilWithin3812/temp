import { PutMetricDataCommand } from '@aws-sdk/client-cloudwatch';
import { describe, expect, it, vi } from 'vitest';
import { checkHealth } from './healthCheck';

const URL = 'https://d123.cloudfront.net/api/health';

function setup(answer: () => Promise<Response>) {
  const cloudwatch = { send: vi.fn(async (_command: unknown) => ({})) };
  const fetch = vi.fn(answer) as unknown as typeof globalThis.fetch;
  const run = () => checkHealth({ url: URL, fetch, cloudwatch: cloudwatch as never, timeoutMs: 50 });
  const published = () =>
    cloudwatch.send.mock.calls.map(([c]) => {
      const cmd = c as PutMetricDataCommand;
      expect(cmd).toBeInstanceOf(PutMetricDataCommand);
      return { ns: cmd.input.Namespace, data: cmd.input.MetricData };
    });
  return { run, fetch, published };
}

describe('health check job', () => {
  it('publishes Circle/Health Up = 1 when /api/health answers { ok: true }', async () => {
    const s = setup(async () => Response.json({ ok: true }));
    expect(await s.run()).toBe(1);
    expect(s.fetch).toHaveBeenCalledWith(URL, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(s.published()).toEqual([{ ns: 'Circle/Health', data: [{ MetricName: 'Up', Value: 1, Unit: 'Count' }] }]);
  });

  it.each([
    ['a 5xx', async () => new Response('bad gateway', { status: 502 })],
    ['a 200 that is not the API', async () => new Response('<html>', { status: 200 })],
    ['a network error', async () => Promise.reject(new TypeError('fetch failed'))],
  ])('publishes 0 on %s', async (_name, answer) => {
    const s = setup(answer);
    expect(await s.run()).toBe(0);
    expect(s.published()[0]!.data).toEqual([{ MetricName: 'Up', Value: 0, Unit: 'Count' }]);
  });

  it('publishes 0 when the site takes too long', async () => {
    const s = setup(
      () =>
        new Promise<Response>((_resolve, reject) => {
          setTimeout(() => reject(new DOMException('timed out', 'TimeoutError')), 100);
        }),
    );
    expect(await s.run()).toBe(0);
  });
});
