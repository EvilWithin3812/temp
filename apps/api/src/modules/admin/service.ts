import {
  flairId,
  STAT_METRICS,
  type AdminActivity,
  type AdminOverview,
  type AdminPeople,
  type AdminPeopleQuery,
  type AdminRange,
  type AdminSystem,
  type FlairId,
  type StatMetric,
} from '@circle/shared';
import { campusDay, campusIso } from '../../campusTime';
import type { Clock } from '../../clock';
import type { AccountsService, PeopleReport } from '../accounts';
import type { Viewer } from '../auth';
import type { StatsReader } from '../stats';
import { planRange, type Period, type RangePlan } from './ranges';
import type { AdminRepository } from './repository';
import type { SystemMetrics } from './system';

/** Supabase's free plan: 500 MB per database. */
export const DATABASE_LIMIT_BYTES = 500 * 1024 * 1024;
/** The monthly AWS budget (decision 29 / Hosting → Cost alarm), in USD. */
export const BUDGET_USD = 6;
/** Visits listed on the System tab. */
export const VISITS_SHOWN = 20;
/**
 * Opening the page calls several endpoints: requests by the same admin within this gap are one
 * visit (per server), so the visits list shows visits, not API calls.
 */
export const VISIT_GAP_MS = 10 * 60 * 1000;

const METRICS = Object.keys(STAT_METRICS) as StatMetric[];
const USAGE = METRICS.filter((m) => STAT_METRICS[m].section === 'usage');
const NOT_USAGE = METRICS.filter((m) => STAT_METRICS[m].section !== 'usage');
/**
 * "Busiest hours": every activity counter, but not app opens (usage), sign-ups, or anonymous posts
 * (already counted in posts: adding them would count those posts twice).
 */
const HEAT_METRICS = NOT_USAGE.filter((m) => m !== 'account.created' && m !== 'post.created.anonymous');

const firstName = (fullName: string | null) => (fullName ?? '').trim().split(/\s+/)[0] ?? '';

export type AdminService = ReturnType<typeof createAdminService>;

/**
 * The admin page's four tabs (docs/TECH.md decision 29). Read-only. People figures come from the
 * accounts module (identity), activity only from the stats counters, system numbers from AWS and
 * Postgres. Privacy: it never reads author links, author ids or content, and no content number is
 * ever split by kind, course or batch (tests check both).
 */
export function createAdminService(deps: {
  people: PeopleReport;
  stats: StatsReader;
  repo: AdminRepository;
  system: SystemMetrics;
  accounts: Pick<AccountsService, 'getById'>;
  now: Clock;
}) {
  const { people, stats, repo, system, accounts, now } = deps;
  /** Admin account id → when this server last recorded their visit. */
  const lastVisit = new Map<string, number>();

  async function plan(range: AdminRange): Promise<RangePlan> {
    if (range !== 'all') return planRange(range, now(), null);
    const [statsFirst, peopleFirst] = await Promise.all([stats.firstHour(), people.firstSignUp()]);
    const firsts = [statsFirst, peopleFirst].filter((d): d is Date => d !== null);
    return planRange(range, now(), firsts.length ? new Date(Math.min(...firsts.map((d) => d.getTime()))) : null);
  }

  const totalsIn = (p: Period | null) => (p ? stats.totals(p.from, p.to) : Promise.resolve(null));

  /** Bucket start → metric → sum. */
  async function seriesByPoint(p: RangePlan): Promise<Map<string, Map<string, number>>> {
    const out = new Map<string, Map<string, number>>();
    for (const s of await stats.series(p.current.from, p.current.to, p.bucket)) {
      const key = s.at.toISOString();
      const row = out.get(key) ?? new Map<string, number>();
      row.set(s.metric, (row.get(s.metric) ?? 0) + s.n);
      out.set(key, row);
    }
    return out;
  }

  return {
    /** Records a visit to the admin page (at most one per admin per VISIT_GAP_MS per server). */
    async recordVisit(viewer: Viewer): Promise<void> {
      const at = now();
      const last = lastVisit.get(viewer.accountId);
      if (last !== undefined && at.getTime() - last < VISIT_GAP_MS) return;
      await repo.recordVisit(viewer.accountId, at);
      lastVisit.set(viewer.accountId, at.getTime());
    },

    async overview(range: AdminRange): Promise<AdminOverview> {
      const p = await plan(range);
      const [accounts, accountsBefore, current, previous, active, activeBefore, series, activeDays, aws, cost, databaseBytes] =
        await Promise.all([
          people.signedUp(),
          p.previous ? people.signedUp(p.current.from) : Promise.resolve(null),
          stats.totals(p.current.from, p.current.to),
          totalsIn(p.previous),
          people.activeCount(p.current.fromDay, p.current.toDay),
          p.previous ? people.activeCount(p.previous.fromDay, p.previous.toDay) : Promise.resolve(null),
          seriesByPoint(p),
          people.activeByDay(p.current.fromDay, p.current.toDay),
          system.aws(),
          system.cost(),
          repo.databaseBytes(),
        ]);
      const figure = (m: StatMetric) => ({ value: current.get(m) ?? 0, previous: previous ? (previous.get(m) ?? 0) : null });
      return {
        range,
        accounts: { value: accounts, previous: accountsBefore },
        newAccounts: figure('account.created'),
        activeUsers: { value: active, previous: activeBefore },
        posts: figure('post.created'),
        errors24h: aws.lambda.errors24h,
        databaseBytes,
        databaseLimitBytes: DATABASE_LIMIT_BYTES,
        mediaBytes: aws.media.bytes,
        costUsd: cost.monthUsd,
        costForecastUsd: cost.forecastUsd,
        series: p.points.map((at) => ({
          at: campusIso(at),
          signups: series.get(at.toISOString())?.get('account.created') ?? 0,
          // Active users are marked per IST day: an hourly point shows its day's figure.
          active: activeDays.get(campusDay(at)) ?? 0,
        })),
      };
    },

    async people(query: AdminPeopleQuery): Promise<AdminPeople> {
      const [counts, returning, page] = await Promise.all([people.counts(), people.returning(), people.list(query)]);
      return { counts, returning, ...page };
    },

    async activity(range: AdminRange): Promise<AdminActivity> {
      const p = await plan(range);
      const [current, previous, flairRows, heatRows, series] = await Promise.all([
        stats.totals(p.current.from, p.current.to),
        totalsIn(p.previous),
        stats.flairs('post.created', p.current.from, p.current.to),
        stats.heat(p.current.from, p.current.to, HEAT_METRICS),
        seriesByPoint(p),
      ]);
      const heat = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
      for (const c of heatRows) heat[c.weekday]![c.hour]! += c.n;
      return {
        range,
        totals: NOT_USAGE.map((metric) => ({
          metric,
          label: STAT_METRICS[metric].label,
          section: STAT_METRICS[metric].section,
          value: current.get(metric) ?? 0,
          previous: previous ? (previous.get(metric) ?? 0) : null,
        })),
        // Flairs no longer in the list are left out (the flair list can change without a migration).
        flairs: flairRows.flatMap((f) => (flairId.safeParse(f.flair).success ? [{ flair: f.flair as FlairId, n: f.n }] : [])),
        heat,
        features: USAGE.map((metric) => ({ metric, label: STAT_METRICS[metric].label, n: current.get(metric) ?? 0 })).sort(
          (a, b) => b.n - a.n,
        ),
        series: Object.fromEntries(
          METRICS.map((m) => [m, p.points.map((at) => ({ at: campusIso(at), n: series.get(at.toISOString())?.get(m) ?? 0 }))]),
        ),
      };
    },

    async system(): Promise<AdminSystem> {
      const [aws, cost, database, visits] = await Promise.all([
        system.aws(),
        system.cost(),
        repo.databaseBytes().then(
          (bytes) => ({ ok: true, bytes }),
          () => ({ ok: false, bytes: 0 }),
        ),
        repo.recentVisits(VISITS_SHOWN),
      ]);
      const names = new Map<string, string>();
      for (const id of new Set(visits.map((v) => v.accountId))) names.set(id, firstName((await accounts.getById(id))?.fullName ?? null));
      const { errors24h, requests24h } = aws.lambda;
      // Healthy: the database answers, and (when AWS can be read) at most 1% of requests failed.
      const errorsOk = errors24h === null || requests24h === null || errors24h <= requests24h * 0.01;
      return {
        fetchedAt: now().toISOString(),
        health: { ok: database.ok && errorsOk, ...aws.lambda, coldStarts24h: null },
        traffic: aws.traffic,
        database: { bytes: database.bytes, limitBytes: DATABASE_LIMIT_BYTES },
        media: aws.media,
        cost: { monthUsd: cost.monthUsd, forecastUsd: cost.forecastUsd, budgetUsd: BUDGET_USD },
        alerts: aws.alerts,
        visits: visits.map((v) => ({ name: names.get(v.accountId) ?? '', at: v.at.toISOString() })),
      };
    },
  };
}
