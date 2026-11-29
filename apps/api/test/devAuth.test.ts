import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDevAccounts } from '../src/db/devSeed';
import { createHarness, PUBLIC_ORIGIN, STAFF, STUDENT, type Harness } from './harness';

const KABIR = 'E23BBAU0107';
const listing = { title: 'Desk lamp', pricePaise: 30000, category: 'Hostel', condition: 'Good', photoLabels: ['Lamp'] };

let dev: Harness;
let off: Harness;
beforeAll(async () => {
  dev = await createHarness({ authMode: 'dev' });
  off = await createHarness({ authMode: 'off' });
});
beforeEach(async () => {
  await dev.reset();
  await seedDevAccounts(dev.accounts);
});
afterAll(async () => {
  await Promise.all([dev.close(), off.close()]);
});

describe('X-Dev-User on signed-in routes', () => {
  it('works in dev mode', async () => {
    const res = await dev.get('/api/market/listings').set('X-Dev-User', KABIR);
    expect(res.status).toBe(200);
  });

  it('is ignored when AUTH_MODE=off, even for a seeded account', async () => {
    const res = await off.get('/api/market/listings').set('X-Dev-User', KABIR);
    expect(res.status).toBe(401);
    expect((await off.get('/api/dev/accounts')).status).toBe(404);
  });

  it('never overrides a real session: the session decides who you are', async () => {
    const token = await dev.signUpActive(STUDENT);
    const res = await dev.post('/api/market/listings', token).set('X-Dev-User', KABIR).send(listing).expect(201);
    expect(res.body.seller).toBe('E23CSEU2281');
  });

  it('a pending session is still a real session: 401, not the header', async () => {
    const { token } = await dev.signIn(STUDENT);
    await dev.get('/api/market/listings', token).set('X-Dev-User', KABIR).expect(401);
  });

  it('with a stale cookie, the header applies (no live session)', async () => {
    const res = await dev.get('/api/market/listings', 'not-a-real-token').set('X-Dev-User', KABIR);
    expect(res.status).toBe(200);
  });
});

describe('GET /api/auth/session dev fallback', () => {
  it('in dev mode with no session, a seeded account reads as active', async () => {
    const res = await dev.getSession().set('X-Dev-User', KABIR.toLowerCase()).expect(200);
    expect(res.body).toMatchObject({ status: 'active', me: { kind: 'student', firstName: 'Kabir', enrollment: KABIR } });
  });

  it('an unknown enrollment is signed out', async () => {
    expect((await dev.getSession().set('X-Dev-User', 'E99XXXU9999')).body).toEqual({ status: 'signed_out' });
  });

  it('a real session wins over the header', async () => {
    const token = await dev.signUpActive(STUDENT);
    const res = await dev.getSession(token).set('X-Dev-User', KABIR);
    expect(res.body.me.enrollment).toBe('E23CSEU2281');
    const { token: pending } = await dev.signIn(STAFF);
    expect((await dev.getSession(pending).set('X-Dev-User', KABIR)).body.status).toBe('pending');
  });

  it('is off when AUTH_MODE=off', async () => {
    await seedDevAccounts(off.accounts);
    expect((await off.getSession().set('X-Dev-User', KABIR)).body).toEqual({ status: 'signed_out' });
  });
});

describe('staff on Buy & Sell', () => {
  it("can browse but can't list: 403 with a clear message", async () => {
    const token = await dev.signUpActive(STAFF);
    await dev.get('/api/market/listings', token).expect(200);
    const res = await dev.post('/api/market/listings', token).set('Origin', PUBLIC_ORIGIN).send(listing).expect(403);
    expect(res.body.error).toEqual({ code: 'forbidden', message: expect.stringMatching(/enrollment number/) });
  });
});
