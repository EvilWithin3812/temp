import request from 'supertest';
import { createApp } from '../app';
import type { AuthMode } from '../config';
import { createMemoryRepositories, createServices, type Repositories, type Services } from '../container';
import { DEV_ACCOUNTS } from '../modules/accounts';

export const KABIR = 'E23BBAU0107';
export const AARAV = 'E22CSEU0451';
export const MEERA = 'E21ECEU0213';
export const RIYA = 'E24BBAU0332';

export const START = new Date('2026-11-01T10:00:00.000Z');

/**
 * An app on in-memory repositories with the dev accounts seeded and a movable clock.
 * Every response body is recorded in `bodies` for the privacy scan.
 */
export async function createHarness(opts: { authMode?: AuthMode } = {}) {
  let nowMs = START.getTime();
  const clock = {
    now: () => new Date(nowMs),
    /** Moves time forward (each call also guarantees later timestamps for later actions). */
    advance(ms: number) {
      nowMs += ms;
    },
  };
  const repos: Repositories = createMemoryRepositories();
  const services: Services = createServices(repos, clock.now);
  const accountIds: string[] = [];
  for (const a of DEV_ACCOUNTS) accountIds.push((await repos.accounts.upsertByEnrollment(a)).id);

  const app = createApp({ services, authMode: opts.authMode ?? 'dev' });
  const bodies: string[] = [];

  async function call(
    method: 'get' | 'post',
    path: string,
    as?: string,
    body?: unknown,
  ): Promise<request.Response> {
    let req = request(app)[method](path);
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
    accountIds,
    bodies,
    get: (path: string, as?: string) => call('get', path, as),
    post: (path: string, as?: string, body?: unknown) => call('post', path, as, body),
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
