import {
  FLAIRS, STAT_METRICS, type AccountKind, type AdminActivity, type AdminOverview, type AdminPeople,
  type AdminPeopleQuery, type AdminRange, type AdminSystem, type AdminUser, type StatMetric,
} from '@circle/shared';
import { addDays, istDayKey, istHour, istStart } from '../../lib/istDate';
import type { CircleApi } from '../types';

/**
 * Mock admin numbers: plausible, deterministic (seeded from today's IST date), and shaped exactly
 * like the shared schemas. Only made-up people; nothing here comes from the mock's other tables.
 */

interface MockAdminDeps {
  now: () => Date;
  /**
   * MOCK ONLY: every signed-in mock user counts as an admin, so `/admin` can be seen on localhost.
   * The real API admits only the accounts in ADMIN_ACCOUNT_IDS and answers 404 to everyone else.
   */
  isAdmin: () => boolean;
  /** The signed-in mock user's first name (shown in "Admin visits"). */
  adminName: () => string;
  wait: <T>(value: T) => Promise<T>;
  notFound: () => Promise<never>;
}

const PAGE_SIZE = 50;
/** The mock's "launch day": history for `all` starts here. */
const LAUNCH_DAY = '2026-09-01';
const MB = 1024 * 1024;

/** Small seeded PRNG (mulberry32), so the same day always shows the same numbers. */
function rng(seed: string): () => number {
  let h = 1779033703;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const between = (r: () => number, lo: number, hi: number) => Math.round(lo + r() * (hi - lo));

/** Bucket starts (ISO) for a range: hours so far today, or whole IST days ending today. */
function buckets(range: AdminRange, now: Date): string[] {
  const today = istDayKey(now);
  if (range === 'today') return Array.from({ length: istHour(now) + 1 }, (_, h) => istStart(today, h));
  const days = range === '7d' ? 7 : range === '30d' ? 30 : range === '6m' ? 182 : daysBetween(LAUNCH_DAY, today) + 1;
  return Array.from({ length: days }, (_, i) => istStart(addDays(today, i - days + 1)));
}
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
/** How busy an IST hour is (0–1): quiet at night, peaks at lunch and late evening. */
function hourWeight(hour: number): number {
  if (hour < 7) return hour < 2 ? 0.35 : 0.06;
  if (hour < 12) return 0.4;
  if (hour < 15) return 0.75;
  if (hour < 19) return 0.55;
  return 1;
}

const FIRST = ['Aarav', 'Diya', 'Kabir', 'Ishita', 'Vihaan', 'Ananya', 'Reyansh', 'Saanvi', 'Arjun', 'Myra', 'Advait', 'Kiara', 'Rohan', 'Tara', 'Dev'];
const LAST = ['Sharma', 'Verma', 'Malhotra', 'Iyer', 'Gupta', 'Nair', 'Kapoor', 'Reddy', 'Singh', 'Bose'];
const COURSES = [
  { name: 'CSE', code: 'CSEU' }, { name: 'BBA (Hons)', code: 'BBAU' }, { name: 'ECE', code: 'ECEU' },
  { name: 'B.Des', code: 'BDSU' }, { name: 'Law', code: 'LAWU' },
];

/** 120 made-up accounts: 108 students across courses and batches, 12 staff and faculty. */
function seedPeople(today: string): AdminUser[] {
  const r = rng(`people:${today}`);
  return Array.from({ length: 120 }, (_, i): AdminUser => {
    const name = `${FIRST[i % FIRST.length]} ${LAST[(i * 7) % LAST.length]}`;
    const joinedOn = addDays(today, -Math.floor((i * 92) / 120));
    const seenAgo = between(r, 0, 20);
    const lastSeenOn = seenAgo > 16 ? null : addDays(today, -Math.min(seenAgo, daysBetween(joinedOn, today)));
    const status = i === 37 ? 'suspended' : 'active';
    if (i % 10 === 9) return { name, enrollment: null, kind: 'staff', course: null, year: null, status, joinedOn, lastSeenOn };
    const batch = 22 + (i % 4);
    const course = COURSES[i % COURSES.length]!;
    return {
      name, kind: 'student', course: course.name, year: 26 - batch, status, joinedOn, lastSeenOn,
      enrollment: `E${batch}${course.code}${String(100 + i * 3).padStart(4, '0')}`,
    };
  });
}
/** A student's batch (the year they joined, e.g. 2023) from their enrollment number. */
const batchOf = (u: AdminUser) => (u.enrollment ? 2000 + Number(u.enrollment.slice(1, 3)) : null);

function tally<K>(items: K[]): Array<[K, number]> {
  const counts = new Map<K, number>();
  for (const k of items) counts.set(k, (counts.get(k) ?? 0) + 1);
  return [...counts];
}

export function createMockAdmin(deps: MockAdminDeps): CircleApi['admin'] {
  const { now, isAdmin, wait, notFound } = deps;
  const guard = <T,>(make: () => T): Promise<T> => (isAdmin() ? wait(make()) : notFound());

  const overview = (range: AdminRange): AdminOverview => {
    const n = now();
    const r = rng(`overview:${range}:${istDayKey(n)}`);
    const series = buckets(range, n).map((at) => {
      const w = range === 'today' ? hourWeight(istHour(at)) : 0.6 + r() * 0.4;
      return { at, signups: between(r, 0, range === 'today' ? 3 : 9 * w), active: between(r, 20, 160 * w) };
    });
    const signups = series.reduce((s, p) => s + p.signups, 0);
    const prev = (v: number) => (range === 'all' ? null : Math.max(0, Math.round(v * (0.7 + r() * 0.5))));
    const active = Math.max(...series.map((p) => p.active), 0);
    return {
      range,
      accounts: { value: 412, previous: range === 'all' ? null : 412 - signups },
      newAccounts: { value: signups, previous: range === 'all' ? null : range === 'today' ? 0 : prev(signups) },
      activeUsers: { value: active, previous: prev(active) },
      posts: { value: between(r, 20, 60) * series.length, previous: prev(between(r, 20, 60) * series.length) },
      errors24h: 0,
      databaseBytes: 38 * MB,
      databaseLimitBytes: 500 * MB,
      mediaBytes: 1.2 * 1024 * MB,
      costUsd: 1.84,
      costForecastUsd: 3.1,
      series,
    };
  };

  const people = (query: AdminPeopleQuery): AdminPeople => {
    const all = seedPeople(istDayKey(now()));
    const q = query.q?.trim().toLowerCase();
    const matching = all.filter((u) =>
      (!q || u.name.toLowerCase().includes(q) || (u.enrollment?.toLowerCase().includes(q) ?? false))
      && (!query.kind || u.kind === query.kind)
      && (!query.course || u.course === query.course)
      && (query.batch === undefined || batchOf(u) === query.batch));
    const start = Number(query.cursor ?? 0);
    const users = matching.slice(start, start + PAGE_SIZE);
    const end = start + users.length;
    const students = all.filter((u) => u.kind === 'student');
    return {
      counts: {
        total: all.length,
        byKind: tally<AccountKind>(all.map((u) => u.kind)).map(([kind, n]) => ({ kind, n })),
        byCourse: tally(students.map((u) => u.course!)).map(([course, n]) => ({ course, n })),
        byBatch: tally(students.map((u) => batchOf(u)!)).map(([batch, n]) => ({ batch, n })).sort((a, b) => b.batch - a.batch),
      },
      returning: { cohort: 25, returned: 16 },
      users,
      matching: matching.length,
      nextCursor: end < matching.length ? String(end) : null,
    };
  };

  const activity = (range: AdminRange): AdminActivity => {
    const n = now();
    const r = rng(`activity:${range}:${istDayKey(n)}`);
    const at = buckets(range, n);
    const metrics = Object.entries(STAT_METRICS) as Array<[StatMetric, (typeof STAT_METRICS)[StatMetric]]>;
    const series: AdminActivity['series'] = {};
    for (const [metric] of metrics) {
      const scale = metric.startsWith('open.') ? 60 : metric === 'dm.message' ? 40 : between(r, 1, 14);
      series[metric] = at.map((a) => ({ at: a, n: between(r, 0, scale * (range === 'today' ? hourWeight(istHour(a)) : 1)) }));
    }
    const total = (m: StatMetric) => series[m]!.reduce((s, p) => s + p.n, 0);
    const totals = metrics
      .filter(([, def]) => def.section !== 'usage')
      .map(([metric, def]) => {
        const value = total(metric);
        return { metric, label: def.label, section: def.section, value, previous: range === 'all' ? null : between(r, 0, value * 1.3) };
      });
    const features = metrics
      .filter(([, def]) => def.section === 'usage')
      .map(([metric, def]) => ({ metric, label: def.label, n: total(metric) }))
      .sort((a, b) => b.n - a.n);
    const flairs = FLAIRS.map((f) => ({ flair: f.id, n: between(r, 0, 40) })).sort((a, b) => b.n - a.n);
    const heat = Array.from({ length: 7 }, (_, day) =>
      Array.from({ length: 24 }, (_, hour) => between(r, 0, 40 * hourWeight(hour) * (day >= 5 ? 0.7 : 1))));
    return { range, totals, flairs, heat, features, series };
  };

  const system = (): AdminSystem => {
    const n = now();
    const ago = (min: number) => new Date(n.getTime() - min * 60_000).toISOString();
    return {
      fetchedAt: ago(3),
      health: { status: 'normal', errors24h: 0, requests24h: 18_420, medianMs: 84, p95Ms: 310, coldStarts24h: 37 },
      traffic: { requests24h: 52_300, bytes24h: 1.8 * 1024 * MB, cacheHitPct: 91.4, errorRatePct: 0.02 },
      database: { bytes: 38 * MB, limitBytes: 500 * MB },
      media: { bytes: 1.2 * 1024 * MB, files: 2_140 },
      cost: { monthUsd: 1.84, forecastUsd: 3.1, budgetUsd: 6 },
      alerts: [{ name: 'API errors', state: 'OK', at: ago(60 * 26) }],
      visits: [{ name: deps.adminName(), at: ago(1) }, { name: deps.adminName(), at: ago(60 * 22) }],
    };
  };

  return {
    overview: (range) => guard(() => overview(range)),
    people: (query) => guard(() => people(query)),
    activity: (range) => guard(() => activity(range)),
    system: () => guard(system),
  };
}
