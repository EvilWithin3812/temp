import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPgSessionStore } from '../src/modules/auth/pgSessions';
import { hashToken } from '../src/modules/auth/sessions';
import { createHarness, NOW, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
beforeEach(() => h.reset());
afterAll(() => h.close());

let n = 0;
async function newAccountId(): Promise<string> {
  n += 1;
  return (await h.accounts.findOrCreate({ oid: `oid-sess-${n}`, email: 'rahul.sharma@bennett.edu.in', name: null })).id;
}

const liveSessions = async (accountId: string) =>
  Number((await h.ownerPool.query('SELECT count(*) FROM identity.sessions WHERE account_id = $1', [accountId])).rows[0].count);

describe('destroyAll', () => {
  it('ends every session of the account and only that account', async () => {
    const id = await newAccountId();
    const other = await newAccountId();
    const a = await h.stores.sessions.create(id);
    const b = await h.stores.sessions.create(id);
    const c = await h.stores.sessions.create(other);
    await h.stores.sessions.destroyAll(id);
    expect(await h.stores.sessions.resolve(a)).toBeNull();
    expect(await h.stores.sessions.resolve(b)).toBeNull();
    expect(await liveSessions(id)).toBe(0);
    expect(await h.stores.sessions.resolve(c)).toBe(other);
  });

  it('a sign-in landing mid-way never leaves a session sign-out-all cannot reach', async () => {
    const id = await newAccountId();
    await h.stores.sessions.create(id);

    // Right after the store's DELETE, another device signs in.
    let fired = false;
    const racing = new Proxy(h.identityPool, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver) as unknown;
        if (prop !== 'query' || typeof value !== 'function') return value;
        return async (...args: unknown[]) => {
          const result = await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
          if (!fired) {
            fired = true;
            await h.stores.sessions.create(id);
          }
          return result;
        };
      },
    });

    await createPgSessionStore(racing, () => NOW).destroyAll(id);
    expect(fired).toBe(true);
    // Every session row carries its account id, so the late one is reachable: sign-out-all again ends it.
    expect(await liveSessions(id)).toBe(1);
    await h.stores.sessions.destroyAll(id);
    expect(await liveSessions(id)).toBe(0);
  });

  it('an account with no sessions is fine', async () => {
    await h.stores.sessions.destroyAll(await newAccountId());
    expect(hashToken('x')).toHaveLength(64);
  });
});
