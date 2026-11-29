import { describe, expect, it } from 'vitest';
import { systemClock } from '../clock';
import { createMemoryRepositories, createModuleServices } from '../container';
import { DEV_ACCOUNTS } from '../modules/accounts';
import { seedDev, DEV_LISTINGS, DEV_MATCHES, istTime } from './devSeed';

describe('dev seed', () => {
  it('is idempotent', async () => {
    const repos = createMemoryRepositories();
    const services = createModuleServices(repos, { now: systemClock, onRevoked: async () => {} });
    expect(await seedDev(repos, services)).toEqual({ accounts: 6, listings: DEV_LISTINGS.length, matches: DEV_MATCHES.length });
    expect(await seedDev(repos, services)).toEqual({ accounts: 6, listings: 0, matches: 0 });
    expect(await repos.accounts.listActive()).toHaveLength(6);

    const kabir = await services.accounts.findByEnrollment('E23BBAU0107');
    if (!kabir) throw new Error('missing');
    const visible = await services.market.list(kabir);
    expect(visible).toHaveLength(DEV_LISTINGS.length);
    expect(visible.filter((l) => l.status === 'sold')).toHaveLength(1);

    const matches = await services.sports.list(kabir);
    expect(matches).toHaveLength(DEV_MATCHES.length);
    expect(matches[matches.length - 1]).toMatchObject({ sport: 'Table tennis', status: 'full', playersIn: 2 });
    expect(matches.find((m) => m.sport === 'Cricket')).toMatchObject({ isMine: true, playersIn: 5, playersTotal: 8 });
    expect(matches.find((m) => m.sport === 'Badminton')).toMatchObject({ organizer: { name: 'Aarav' }, playersIn: 3, playersTotal: 4 });

    const riya = await services.accounts.findByEnrollment('E24BBAU0332');
    if (!riya) throw new Error('missing');
    const [dm] = await services.chat.list(riya);
    expect(dm).toMatchObject({
      role: 'player',
      other: { name: 'Kabir' },
      subject: { kind: 'match', sport: 'Cricket', request: { status: 'requested' } },
      lastMessage: { text: 'Can I join? I bowl medium pace.', mine: true },
    });
  });

  it('schedules seeded games in Indian time, never in the past', () => {
    const now = new Date('2026-11-29T12:00:00Z'); // 17:30 IST
    expect(istTime(now, 1, 19, 0).toISOString()).toBe('2026-11-30T13:30:00.000Z');
    expect(istTime(now, 1, 6, 30).toISOString()).toBe('2026-11-30T01:00:00.000Z');
    expect(istTime(now, 3, 16, 0).toISOString()).toBe('2026-12-02T10:30:00.000Z');
    const late = new Date('2026-11-29T15:00:00Z'); // 20:30 IST, so today 19:00 has passed
    expect(istTime(late, 0, 19, 0).toISOString()).toBe('2026-11-30T13:30:00.000Z');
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
