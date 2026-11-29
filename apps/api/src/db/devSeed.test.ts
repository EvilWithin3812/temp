import { describe, expect, it } from 'vitest';
import { systemClock } from '../clock';
import { createMemoryRepositories, createModuleServices } from '../container';
import { DEV_ACCOUNTS } from '../modules/accounts';
import { seedDev, DEV_LISTINGS } from './devSeed';

describe('dev seed', () => {
  it('is idempotent', async () => {
    const repos = createMemoryRepositories();
    const services = createModuleServices(repos, { now: systemClock, onRevoked: async () => {} });
    expect(await seedDev(repos, services)).toEqual({ accounts: 6, listings: DEV_LISTINGS.length });
    expect(await seedDev(repos, services)).toEqual({ accounts: 6, listings: 0 });
    expect(await repos.accounts.listActive()).toHaveLength(6);

    const kabir = await services.accounts.findByEnrollment('E23BBAU0107');
    if (!kabir) throw new Error('missing');
    const visible = await services.market.list(kabir);
    expect(visible).toHaveLength(DEV_LISTINGS.length);
    expect(visible.filter((l) => l.status === 'sold')).toHaveLength(1);
  });

  it('makes active student accounts with a dev oid, a masked email and an author id', async () => {
    const repos = createMemoryRepositories();
    const services = createModuleServices(repos, { now: systemClock, onRevoked: async () => {} });
    await seedDev(repos, services);
    for (const dev of DEV_ACCOUNTS) {
      const account = await repos.accounts.findByOid(`dev:${dev.enrollment}`);
      expect(account).toMatchObject({
        status: 'active',
        kind: 'student',
        enrollment: dev.enrollment,
        fullName: dev.fullName,
        maskedEmail: `${dev.enrollment[0]}••••••@bennett.edu.in`,
        authorId: expect.any(String),
      });
    }
  });
});
