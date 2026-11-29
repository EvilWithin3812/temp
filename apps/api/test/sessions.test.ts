import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createSessionStore, hashToken } from '../src/modules/auth/sessions';
import { createHarness, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
beforeEach(() => h.reset());
afterAll(() => h.close());

const ACCOUNT = '00000000-0000-0000-0000-000000000001';

/** Every live session of the account is listed in its set, so sign-out-all can reach it. */
async function untrackedSessions(accountId: string): Promise<string[]> {
  const tracked = new Set(await h.redis.smembers(`acct_sess:${accountId}`));
  const untracked: string[] = [];
  for (const key of await h.redis.keys('sess:*')) {
    if ((await h.redis.get(key)) === accountId && !tracked.has(key.slice('sess:'.length))) untracked.push(key);
  }
  return untracked;
}

describe('destroyAll', () => {
  it('ends every session of the account and only that account', async () => {
    const real = createSessionStore(h.redis);
    const a = await real.create(ACCOUNT);
    const b = await real.create(ACCOUNT);
    const other = await real.create('00000000-0000-0000-0000-000000000002');
    await real.destroyAll(ACCOUNT);
    expect(await real.resolve(a)).toBeNull();
    expect(await real.resolve(b)).toBeNull();
    expect(await h.redis.exists(`acct_sess:${ACCOUNT}`)).toBe(0);
    expect(await real.resolve(other)).not.toBeNull();
  });

  it('is atomic: a sign-in landing mid-way never leaves a session sign-out-all cannot reach', async () => {
    const real = createSessionStore(h.redis);
    await real.create(ACCOUNT);

    // After the store's first read of the session set, another device signs in.
    let fired = false;
    const racing = new Proxy(h.redis, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver) as unknown;
        if (typeof value !== 'function') return value;
        return async (...args: unknown[]) => {
          const result = await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
          if (!fired && (prop === 'smembers' || prop === 'eval')) {
            fired = true;
            await real.create(ACCOUNT);
          }
          return result;
        };
      },
    }) as Redis;

    await createSessionStore(racing).destroyAll(ACCOUNT);
    expect(fired).toBe(true);
    expect(await untrackedSessions(ACCOUNT)).toEqual([]);
  });

  it('a set with no sessions is fine', async () => {
    await createSessionStore(h.redis).destroyAll(ACCOUNT);
    expect(await h.redis.exists(`acct_sess:${ACCOUNT}`)).toBe(0);
    expect(hashToken('x')).toHaveLength(64);
  });
});
