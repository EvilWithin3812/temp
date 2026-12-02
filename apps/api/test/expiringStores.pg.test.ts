import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expiringStoresContract } from '../src/testing/expiringStoresContract';
import { hashToken } from '../src/modules/auth/sessions';
import { createHarness, NOW, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(() => h.close());

let n = 0;
/** A real account row (sessions reference identity.accounts). */
async function newAccountId(): Promise<string> {
  n += 1;
  const account = await h.accounts.findOrCreate({ oid: `oid-store-${n}`, email: 'rahul.sharma@bennett.edu.in', name: null });
  return account.id;
}

expiringStoresContract('postgres', async () => {
  await h.reset();
  return { stores: h.stores, advance: (ms) => h.clock.advance(ms), newAccountId };
});

describe('postgres: what the tables hold', () => {
  it('a session row holds the token hash, never the token, with a 30-day expiry', async () => {
    await h.reset();
    const id = await newAccountId();
    const token = await h.stores.sessions.create(id);
    const { rows } = await h.ownerPool.query('SELECT * FROM identity.sessions');
    expect(rows).toEqual([
      {
        token_hash: hashToken(token),
        account_id: id,
        created_at: NOW,
        expires_at: new Date(NOW.getTime() + 30 * 24 * 3600 * 1000),
      },
    ]);
  });

  it('a new session sweeps expired sessions, flows and rate-limit windows, and keeps live ones', async () => {
    await h.reset();
    const id = await newAccountId();
    const old = await h.stores.sessions.create(id);
    await h.stores.flows.save('old-state', { nonce: 'n', verifier: 'v' });
    await h.stores.rateLimits.hit('old-key', 60);
    h.clock.advance(30 * 24 * 3600 * 1000);
    await h.stores.rateLimits.hit('live-key', 3600);
    await h.stores.flows.save('live-state', { nonce: 'n', verifier: 'v' });

    const fresh = await h.stores.sessions.create(id);

    const count = async (sql: string) => (await h.ownerPool.query(sql)).rows.map((r) => Object.values(r)[0]);
    expect(await count('SELECT token_hash FROM identity.sessions')).toEqual([hashToken(fresh)]);
    expect(await count('SELECT state FROM identity.sign_in_flows')).toEqual(['live-state']);
    expect(await count('SELECT key FROM identity.rate_limits')).toEqual(['live-key']);
    expect(old).not.toBe(fresh);
  });

  it('concurrent hits on one key are all counted (the upsert is atomic)', async () => {
    await h.reset();
    const results = await Promise.all(Array.from({ length: 20 }, () => h.stores.rateLimits.hit('busy', 60)));
    expect(results.map((r) => r.hits).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('a flow taken by two callbacks at once is given to only one', async () => {
    await h.reset();
    await h.stores.flows.save('s', { nonce: 'n', verifier: 'v' });
    const taken = await Promise.all([h.stores.flows.take('s'), h.stores.flows.take('s')]);
    expect(taken.filter(Boolean)).toHaveLength(1);
  });
});
