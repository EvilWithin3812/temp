import { describe, expect, it } from 'vitest';
import { ADMIN_RANGES, adminActivity, adminOverview, adminPeople, adminSystem, STAT_METRICS } from '@circle/shared';
import { createMockApi } from './index';

const now = () => new Date('2026-12-02T15:30:00Z'); // 9 pm IST

describe('mock admin API', () => {
  it('answers every range with data that parses with the shared schemas', async () => {
    const api = createMockApi({ signedIn: true, now });
    for (const range of ADMIN_RANGES) {
      const overview = await api.admin.overview(range);
      expect(adminOverview.parse(overview)).toEqual(overview);
      const activity = await api.admin.activity(range);
      expect(adminActivity.parse(activity)).toEqual(activity);
    }
    expect((await api.admin.overview('7d')).series).toHaveLength(7);
    expect((await api.admin.overview('today')).series).toHaveLength(22); // hours 0..21 IST
    expect((await api.admin.overview('all')).accounts.previous).toBeNull();
    const system = await api.admin.system();
    expect(adminSystem.parse(system)).toEqual(system);
  });

  it('is deterministic for a given day', async () => {
    const a = createMockApi({ signedIn: true, now });
    const b = createMockApi({ signedIn: true, now });
    expect(await a.admin.activity('30d')).toEqual(await b.admin.activity('30d'));
  });

  it('lists every non-usage counter in Activity, and usage counters as features', async () => {
    const activity = await createMockApi({ signedIn: true, now }).admin.activity('7d');
    const metrics = Object.entries(STAT_METRICS);
    expect(activity.totals.map((t) => t.metric)).toEqual(metrics.filter(([, d]) => d.section !== 'usage').map(([m]) => m));
    expect(activity.features.map((f) => f.metric).sort()).toEqual(metrics.filter(([, d]) => d.section === 'usage').map(([m]) => m).sort());
  });

  it('pages and filters the accounts list (dates only)', async () => {
    const api = createMockApi({ signedIn: true, now });
    const first = adminPeople.parse(await api.admin.people({}));
    expect(first.users).toHaveLength(50);
    expect(first.matching).toBe(120);
    const second = await api.admin.people({ cursor: first.nextCursor! });
    const third = await api.admin.people({ cursor: second.nextCursor! });
    expect(third.users).toHaveLength(20);
    expect(third.nextCursor).toBeNull();
    for (const u of first.users) {
      expect(u.joinedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (u.lastSeenOn) expect(u.lastSeenOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    const staff = await api.admin.people({ kind: 'staff' });
    expect(staff.users.every((u) => u.kind === 'staff' && u.enrollment === null)).toBe(true);
    expect(staff.matching).toBe(first.counts.byKind.find((k) => k.kind === 'staff')!.n);
    const cse2023 = await api.admin.people({ course: 'CSE', batch: 2023 });
    expect(cse2023.users.every((u) => u.course === 'CSE' && u.enrollment!.startsWith('E23'))).toBe(true);
    const search = await api.admin.people({ q: first.users[3]!.enrollment!.toLowerCase() });
    expect(search.users.map((u) => u.enrollment)).toEqual([first.users[3]!.enrollment]);
  });

  it('answers not_found when signed out, like the API does for non-admins', async () => {
    const api = createMockApi({ signedIn: false, now });
    await expect(api.admin.overview('7d')).rejects.toMatchObject({ code: 'not_found' });
    await expect(api.admin.people({})).rejects.toMatchObject({ code: 'not_found' });
    await expect(api.admin.activity('7d')).rejects.toMatchObject({ code: 'not_found' });
    await expect(api.admin.system()).rejects.toMatchObject({ code: 'not_found' });
  });
});
