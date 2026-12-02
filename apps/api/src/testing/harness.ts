import request from 'supertest';
import { createApp } from '../app';
import type { AuthMode } from '../config';
import {
  createMemoryExpiringStores,
  createMemoryRepositories,
  createServices,
  type Repositories,
  type Services,
} from '../container';
import { seedDevAccounts } from '../db/devSeed';
import { createLogger } from '../log';
import { createMemoryObjectStore } from '../modules/media';
import { createStatsCounter } from '../modules/stats';

export const KABIR = 'E23BBAU0107';
export const AARAV = 'E22CSEU0451';
export const MEERA = 'E21ECEU0213';
export const RIYA = 'E24BBAU0332';
export const DEV = 'E23MECU0118';
export const ISHAAN = 'E25CSEU0907';

export const PUBLIC_ORIGIN = 'http://localhost:5173';
export const START = new Date('2026-11-01T10:00:00.000Z');

/**
 * An app on in-memory repositories with the dev accounts seeded and a movable clock. Requests
 * sign in with `X-Dev-User` (dev mode). Every response body is recorded in `bodies` for the
 * privacy scan. Sessions, sign-in flows and rate limits are in memory too, on the same clock.
 * For real sessions on Postgres, use `test/harness.ts`.
 */
export async function createHarness(
  opts: {
    authMode?: AuthMode;
    originVerifySecret?: string;
    /** Enrollments of seeded accounts that are admins (`ADMIN_ACCOUNT_IDS`). */
    admins?: string[];
  } = {},
) {
  let nowMs = START.getTime();
  const clock = {
    now: () => new Date(nowMs),
    /** Moves time forward (each call also guarantees later timestamps for later actions). */
    advance(ms: number) {
      nowMs += ms;
    },
  };
  const config = { PUBLIC_ORIGIN, AUTH_MODE: opts.authMode ?? 'dev', ORIGIN_VERIFY_SECRET: opts.originVerifySecret } as const;
  const log = createLogger('silent');
  const stores = createMemoryExpiringStores(clock.now);
  const repos: Repositories = createMemoryRepositories(clock.now);
  // Photos in memory, with the dev upload route and `/media/*` (as on localhost).
  const objects = createMemoryObjectStore(clock.now);
  const services: Services = createServices({ repos, stores, microsoft: null, config, objects, log, now: clock.now });
  const seeded = await seedDevAccounts(services.accounts);
  const adminIds = (opts.admins ?? []).map((e) => seeded.find((r) => r.enrollment === e)!.accountId);

  const app = createApp({
    config: { ...config, ADMIN_ACCOUNT_IDS: adminIds },
    services,
    rateLimits: stores.rateLimits,
    localMedia: objects,
    log,
  });
  const bodies: string[] = [];

  async function call(
    method: 'get' | 'post' | 'put' | 'delete',
    path: string,
    as?: string,
    body?: unknown,
  ): Promise<request.Response> {
    let req = request(app)[method](path);
    if (method !== 'get') req = req.set('Origin', PUBLIC_ORIGIN);
    if (as) req = req.set('X-Dev-User', as);
    const res = body === undefined ? await req : await req.send(body as object);
    bodies.push(res.text);
    clock.advance(1000);
    return res;
  }

  return {
    app,
    clock,
    repos,
    services,
    /** A counter on the same in-memory `stats.counts`, for services a test builds itself. */
    stats: createStatsCounter({ repo: repos.stats, now: clock.now, log, strict: true }),
    /** Stored photo files (in memory): `objects.keys()` lists them. */
    objects,
    /** Rate-limit counters (in memory), to read or fill a window in tests. */
    rateLimits: stores.rateLimits,
    /** The seeded dev accounts, in DEV_ACCOUNTS order. */
    seeded,
    accountIds: seeded.map((r) => r.accountId),
    authorIds: seeded.map((r) => r.authorId),
    bodies,
    get: (path: string, as?: string) => call('get', path, as),
    post: (path: string, as?: string, body?: unknown) => call('post', path, as, body),
    put: (path: string, as?: string, body?: unknown) => call('put', path, as, body),
    delete: (path: string, as?: string) => call('delete', path, as),
    /** Nothing to release: everything is in memory. Kept so every test can tear down the same way. */
    close() {},
    /** An active staff account (no enrollment number), as a viewer for direct service calls. */
    async staff() {
      const account = await services.accounts.findOrCreate({ oid: 'oid-staff', email: 'rahul.sharma@bennett.edu.in', name: 'Rahul Sharma' });
      await services.accounts.confirmDetails(account.id, { fullName: 'Rahul Sharma' });
      const ref = services.accounts.toRef((await services.accounts.getById(account.id))!);
      if (!ref) throw new Error('staff account not active');
      return ref;
    },
  };
}

export type Harness = Awaited<ReturnType<typeof createHarness>>;

export const listingInput = (overrides: Record<string, unknown> = {}) => ({
  title: 'Casio fx-991EX calculator',
  pricePaise: 90000,
  category: 'Electronics',
  condition: 'Like new',
  photoLabels: ['Calculator'],
  ...overrides,
});

const HOUR_MS = 60 * 60 * 1000;

/** A `CreateMatchInput` starting `inHours` after the harness clock's current time. */
export const matchInput = (h: Pick<Harness, 'clock'>, overrides: Record<string, unknown> = {}, inHours = 24) => ({
  sport: 'Badminton',
  startsAt: new Date(h.clock.now().getTime() + inHours * HOUR_MS).toISOString(),
  playersTotal: 4,
  playersAlreadyIn: 2,
  ...overrides,
});

/** A `CreateRideInput` departing `inHours` after the harness clock's current time. */
export const rideInput = (h: Pick<Harness, 'clock'>, overrides: Record<string, unknown> = {}, inHours = 24) => ({
  direction: 'leaving',
  destination: 'IGI Airport, T3',
  departAt: new Date(h.clock.now().getTime() + inHours * HOUR_MS).toISOString(),
  seatsTotal: 4,
  ...overrides,
});
