import { describe, expect, it } from 'vitest';
import { systemClock } from '../clock';
import { createMemoryRepositories, createServices } from '../container';
import { seedDev, DEV_LISTINGS } from './devSeed';

describe('dev seed', () => {
  it('is idempotent', async () => {
    const repos = createMemoryRepositories();
    const services = createServices(repos, systemClock);
    expect(await seedDev(repos, services)).toEqual({ accounts: 6, listings: DEV_LISTINGS.length });
    expect(await seedDev(repos, services)).toEqual({ accounts: 6, listings: 0 });
    expect(await repos.accounts.listAll()).toHaveLength(6);

    const kabir = await services.accounts.findByEnrollment('E23BBAU0107');
    if (!kabir) throw new Error('missing');
    const visible = await services.market.list(kabir);
    expect(visible).toHaveLength(DEV_LISTINGS.length);
    expect(visible.filter((l) => l.status === 'sold')).toHaveLength(1);
  });
});
