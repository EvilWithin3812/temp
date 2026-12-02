import { describe, expect, it, vi } from 'vitest';
import { DATABASE_LIMIT_BYTES } from '../modules/admin';
import { runDailyReport, type DailyReportDeps } from './dailyReport';

// 09:00 IST on 2 Dec 2026 (03:30 UTC): "yesterday" is 1 Dec IST.
const NOW = new Date('2026-12-02T03:30:00Z');

function setup(over: { accounts?: number; lastMilestone?: number; databaseBytes?: number; errors?: number | null } = {}) {
  const published: { subject: string; message: string }[] = [];
  const saved: number[] = [];
  const totals = vi.fn(async () => new Map([['account.created', 4], ['post.created', 12], ['reply.created', 30], ['open.feed', 99]]));
  const activeCount = vi.fn(async () => 57);
  const lambdaErrors = vi.fn(async () => (over.errors === undefined ? 2 : over.errors));
  const deps: DailyReportDeps = {
    stats: { totals },
    people: { signedUp: async () => over.accounts ?? 90, activeCount },
    databaseBytes: async () => over.databaseBytes ?? 50 * 1024 * 1024,
    lambdaErrors,
    cost: async () => ({ monthUsd: 0.42, forecastUsd: null }),
    milestones: { last: async () => over.lastMilestone ?? 0, save: async (m) => void saved.push(m) },
    publish: async (subject, message) => void published.push({ subject, message }),
    now: () => NOW,
  };
  return { deps, published, saved, totals, activeCount, lambdaErrors };
}

describe('daily report job', () => {
  it("sends yesterday's (IST) counts: sign-ups, active users, posts, replies, errors, cost", async () => {
    const s = setup();
    expect(await runDailyReport(s.deps)).toEqual(['Circle daily summary for 2026-12-01']);
    const [from, to] = [new Date('2026-11-30T18:30:00Z'), new Date('2026-12-01T18:30:00Z')];
    expect(s.totals).toHaveBeenCalledWith(from, to);
    expect(s.lambdaErrors).toHaveBeenCalledWith(from, to);
    expect(s.activeCount).toHaveBeenCalledWith('2026-12-01', '2026-12-01');
    const message = s.published[0]!.message;
    for (const line of ['Sign-ups: 4', 'Active users: 57', 'Posts: 12', 'Replies: 30', 'Server errors: 2', 'Accounts in total: 90', '0.42 USD', '50 MB of 500 MB']) {
      expect(message).toContain(line);
    }
  });

  it('says "unknown" when CloudWatch or Cost Explorer could not be read', async () => {
    const s = setup({ errors: null });
    s.deps.cost = async () => ({ monthUsd: null, forecastUsd: null });
    await runDailyReport(s.deps);
    expect(s.published[0]!.message).toContain('Server errors: unknown');
    expect(s.published[0]!.message).toContain('this month so far: unknown');
  });

  it('announces a new account milestone once, and remembers it', async () => {
    const s = setup({ accounts: 260, lastMilestone: 100 });
    expect(await runDailyReport(s.deps)).toContain('Circle reached 250 accounts');
    expect(s.saved).toEqual([250]);
    const again = setup({ accounts: 270, lastMilestone: 250 });
    expect(await runDailyReport(again.deps)).toEqual(['Circle daily summary for 2026-12-01']);
    expect(again.saved).toEqual([]);
  });

  it('skips milestones below the first one', async () => {
    const s = setup({ accounts: 99 });
    await runDailyReport(s.deps);
    expect(s.saved).toEqual([]);
  });

  it('warns when the database is at 80% of 500 MB or more', async () => {
    expect(await runDailyReport(setup({ databaseBytes: DATABASE_LIMIT_BYTES * 0.79 }).deps)).toHaveLength(1);
    const full = setup({ databaseBytes: DATABASE_LIMIT_BYTES * 0.8 });
    expect(await runDailyReport(full.deps)).toContain('Circle database over 80% full');
    expect(full.published.at(-1)!.message).toContain('80%');
  });

  it('sends counts only: no names, emails, ids or anything anyone wrote', async () => {
    const s = setup({ accounts: 1000, lastMilestone: 500, databaseBytes: DATABASE_LIMIT_BYTES });
    await runDailyReport(s.deps);
    const all = s.published.map((p) => `${p.subject}\n${p.message}`).join('\n');
    expect(all).not.toMatch(/@|[0-9a-f]{8}-[0-9a-f]{4}-|E\d\d[A-Z]{3,5}\d{4}/);
    // SNS subjects: ASCII, one line, under 100 characters.
    for (const p of s.published) expect(p.subject).toMatch(/^[\x20-\x7e]{1,99}$/);
  });
});
