import { describe, expect, it } from 'vitest';
import type { ExpiringStores } from '../container';
import { FLOW_TTL_SEC } from '../modules/auth/flowStore';
import { SESSION_TTL_SEC } from '../modules/auth/sessions';

export interface ExpiringStoresFixture {
  stores: ExpiringStores;
  /** Moves the stores' clock forward. */
  advance(ms: number): void;
  /** An account id sessions may belong to (on Postgres, a real `identity.accounts` row). */
  newAccountId(): Promise<string>;
}

const SEC = 1000;

/**
 * The behaviour both implementations of sessions, sign-in flows and rate limits must share.
 * Run on memory (`src/testing/expiringStores.test.ts`) and Postgres (`test/expiringStores.pg.test.ts`).
 * `setup` runs before each test and must give a fresh, empty fixture.
 */
export function expiringStoresContract(label: string, setup: () => Promise<ExpiringStoresFixture>) {
  describe(`${label}: sessions`, () => {
    it('create gives a random base64url token that resolves to the account', async () => {
      const f = await setup();
      const id = await f.newAccountId();
      const a = await f.stores.sessions.create(id);
      const b = await f.stores.sessions.create(id);
      expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(a).not.toBe(b);
      expect(await f.stores.sessions.resolve(a)).toBe(id);
      expect(await f.stores.sessions.resolve('not-a-real-token')).toBeNull();
    });

    it('lasts a fixed 30 days: using it never extends it', async () => {
      const f = await setup();
      const token = await f.stores.sessions.create(await f.newAccountId());
      f.advance(SESSION_TTL_SEC * SEC - SEC);
      expect(await f.stores.sessions.resolve(token)).not.toBeNull();
      f.advance(SEC);
      expect(await f.stores.sessions.resolve(token)).toBeNull();
    });

    it('destroy ends only that session', async () => {
      const f = await setup();
      const id = await f.newAccountId();
      const a = await f.stores.sessions.create(id);
      const b = await f.stores.sessions.create(id);
      await f.stores.sessions.destroy(a);
      await f.stores.sessions.destroy('unknown');
      expect(await f.stores.sessions.resolve(a)).toBeNull();
      expect(await f.stores.sessions.resolve(b)).toBe(id);
    });

    it('destroyAll ends every session of the account and only that account', async () => {
      const f = await setup();
      const id = await f.newAccountId();
      const other = await f.newAccountId();
      const a = await f.stores.sessions.create(id);
      const b = await f.stores.sessions.create(id);
      const c = await f.stores.sessions.create(other);
      await f.stores.sessions.destroyAll(id);
      expect(await f.stores.sessions.resolve(a)).toBeNull();
      expect(await f.stores.sessions.resolve(b)).toBeNull();
      expect(await f.stores.sessions.resolve(c)).toBe(other);
      await f.stores.sessions.destroyAll(id); // none left: fine
    });
  });

  describe(`${label}: sign-in flows`, () => {
    const flow = { nonce: 'n-1', verifier: 'v-1' };

    it('can be taken once only', async () => {
      const f = await setup();
      await f.stores.flows.save('state-1', flow);
      expect(await f.stores.flows.take('state-1')).toEqual(flow);
      expect(await f.stores.flows.take('state-1')).toBeNull();
      expect(await f.stores.flows.take('unknown')).toBeNull();
    });

    it('expires after 10 minutes', async () => {
      const f = await setup();
      await f.stores.flows.save('state-1', flow);
      await f.stores.flows.save('state-2', flow);
      f.advance(FLOW_TTL_SEC * SEC - SEC);
      expect(await f.stores.flows.take('state-1')).toEqual(flow);
      f.advance(SEC);
      expect(await f.stores.flows.take('state-2')).toBeNull();
    });
  });

  describe(`${label}: rate limits`, () => {
    it('the first hit starts the window; later hits count without stretching it', async () => {
      const f = await setup();
      expect(await f.stores.rateLimits.hit('k', 60)).toEqual({ hits: 1, resetsInSec: 60 });
      f.advance(20 * SEC);
      expect(await f.stores.rateLimits.hit('k', 60)).toEqual({ hits: 2, resetsInSec: 40 });
      f.advance(39 * SEC);
      expect(await f.stores.rateLimits.hit('k', 60)).toEqual({ hits: 3, resetsInSec: 1 });
    });

    it('starts a new window once the old one has ended', async () => {
      const f = await setup();
      await f.stores.rateLimits.hit('k', 60);
      await f.stores.rateLimits.hit('k', 60);
      f.advance(60 * SEC);
      expect(await f.stores.rateLimits.hit('k', 60)).toEqual({ hits: 1, resetsInSec: 60 });
    });

    it('counts each key on its own', async () => {
      const f = await setup();
      await f.stores.rateLimits.hit('a', 60);
      await f.stores.rateLimits.hit('a', 60);
      expect(await f.stores.rateLimits.hit('b', 60)).toEqual({ hits: 1, resetsInSec: 60 });
    });
  });
}
