import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDevAccounts } from '../src/db/devSeed';
import { createPgAdminRepository } from '../src/modules/admin/repository';
import { createHarness, type Harness } from './harness';

/** Admin visits on Postgres: one row per sitting, even when requests land on several API instances at once. */
let h: Harness;
let accountId: string;
beforeAll(async () => {
  h = await createHarness({ authMode: 'dev' });
});
beforeEach(async () => {
  await h.reset();
  accountId = (await seedDevAccounts(h.accounts)).find((r) => r.enrollment === 'E23BBAU0107')!.accountId;
});
afterAll(() => h.close());

const GAP = 10 * 60 * 1000;

describe('admin visits on Postgres', () => {
  it('records one visit for concurrent requests, and a new one after the gap', async () => {
    // Two repositories stand in for two Lambda instances, each with its own pool connection.
    const a = createPgAdminRepository(h.identityPool);
    const b = createPgAdminRepository(h.identityPool);
    const at = new Date('2026-12-06T10:00:00Z');
    await Promise.all([a.recordVisit(accountId, at, GAP), b.recordVisit(accountId, at, GAP), a.recordVisit(accountId, at, GAP)]);
    expect(await a.recentVisits(10)).toHaveLength(1);

    await b.recordVisit(accountId, new Date(at.getTime() + GAP - 1000), GAP);
    expect(await a.recentVisits(10)).toHaveLength(1);

    await b.recordVisit(accountId, new Date(at.getTime() + GAP + 1000), GAP);
    expect(await a.recentVisits(10)).toHaveLength(2);
  });
});
