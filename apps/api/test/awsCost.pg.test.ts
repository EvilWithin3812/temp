import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPgAdminRepository, COST_CACHE_MS, localSystemMetrics, withStoredCost } from '../src/modules/admin';
import { createHarness, type Harness } from './harness';

/** The AWS cost on Postgres: Cost Explorer read once for every API instance (`stats.aws_cost`). */
let h: Harness;
beforeAll(async () => {
  h = await createHarness({ authMode: 'dev' });
});
beforeEach(() => h.reset());
afterAll(() => h.close());

const reading = { monthUsd: 2.5, forecastUsd: 4 };

describe('shared AWS cost on Postgres', () => {
  it('several instances opening the admin page at once read Cost Explorer once; then once a day', async () => {
    let t = new Date('2026-12-10T10:00:00Z').getTime();
    const now = () => new Date(t);
    const cost = vi.fn(async () => ({ value: reading, complete: true }));
    const live = { aws: localSystemMetrics.aws, cost };
    // Three "Lambda instances", each with its own repository on the shared database.
    const instances = [0, 1, 2].map(() => withStoredCost(live, createPgAdminRepository(h.identityPool), now));
    const results = await Promise.all([...instances, ...instances].map((m) => m.cost()));
    expect(cost).toHaveBeenCalledTimes(1);
    for (const r of results) expect(r).toEqual({ value: reading, complete: true });

    t += COST_CACHE_MS - 1000;
    await instances[2]!.cost();
    expect(cost).toHaveBeenCalledTimes(1);
    t += 2000;
    await instances[1]!.cost();
    expect(cost).toHaveBeenCalledTimes(2);
  });

  it('a failed reading is not saved, so the next visit tries again', async () => {
    const now = () => new Date('2026-12-10T10:00:00Z');
    const cost = vi
      .fn()
      .mockResolvedValueOnce({ value: { monthUsd: null, forecastUsd: null }, complete: false })
      .mockResolvedValue({ value: reading, complete: true });
    const m = withStoredCost({ aws: localSystemMetrics.aws, cost }, createPgAdminRepository(h.identityPool), now);
    expect((await m.cost()).complete).toBe(false);
    expect(await m.cost()).toEqual({ value: reading, complete: true });
    expect(cost).toHaveBeenCalledTimes(2);
  });
});
