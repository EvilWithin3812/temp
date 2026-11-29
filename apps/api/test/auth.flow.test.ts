import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { authSession, me } from '@circle/shared';
import { hashToken, SESSION_TTL_SEC } from '../src/modules/auth/sessions';
import { BENNETT_TENANT_ID } from '../src/modules/auth/microsoft';
import { API_ORIGIN, CLIENT_ID, createHarness, setCookieLine, STAFF, STUDENT, WEB_ORIGIN, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
beforeEach(() => h.reset());
afterAll(() => h.close());

describe('GET /auth/microsoft/start', () => {
  it('redirects to Bennett’s Microsoft tenant with PKCE and binds the flow to the browser', async () => {
    const s = await h.start();
    expect(s.res.status).toBe(302);
    expect(`${s.url.origin}${s.url.pathname}`).toBe(
      `https://login.microsoftonline.com/${BENNETT_TENANT_ID}/oauth2/v2.0/authorize`,
    );
    const p = s.url.searchParams;
    expect(p.get('client_id')).toBe(CLIENT_ID);
    expect(p.get('response_type')).toBe('code');
    expect(p.get('redirect_uri')).toBe(`${API_ORIGIN}/auth/microsoft/callback`);
    expect(p.get('response_mode')).toBe('query');
    expect(p.get('scope')).toBe('openid profile email');
    expect(p.get('code_challenge_method')).toBe('S256');
    expect(p.get('prompt')).toBe('select_account');
    expect(s.state).toMatch(/^[\w-]{43}$/);
    expect(s.nonce).toMatch(/^[\w-]{43}$/);

    expect(s.flowCookie).toBe(s.state);
    const line = setCookieLine(s.res, 'circle_oauth')!;
    expect(line).toMatch(/Path=\/auth\/microsoft/);
    expect(line).toMatch(/HttpOnly/);
    expect(line).toMatch(/SameSite=Lax/);
    expect(line).toMatch(/Max-Age=600/);

    const stored = JSON.parse((await h.redis.get(`oauth:${s.state}`))!);
    expect(stored).toEqual({ nonce: s.nonce, verifier: expect.any(String) });
    expect(await h.redis.ttl(`oauth:${s.state}`)).toBeGreaterThan(590);
  });
});

describe('new student sign-up', () => {
  it('start → callback → pending → confirm → active me', async () => {
    const { res, token } = await h.signIn(STUDENT);
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(`${WEB_ORIGIN}/sign-in`);
    expect(token).toBeTruthy();
    // The flow cookie is cleared.
    expect(setCookieLine(res, 'circle_oauth')).toMatch(/Expires=Thu, 01 Jan 1970/);

    const pending = await h.getSession(token).expect(200);
    expect(authSession.parse(pending.body)).toEqual({
      status: 'pending',
      details: { kind: 'student', fullName: 'Ansh Kumar Sonkar', enrollment: 'E23CSEU2281', course: 'B.Tech CSE', year: 4 },
    });

    const confirmed = await h.confirm(token, { fullName: 'Someone Else', rideNameStyle: 'first_initial' }).expect(200);
    expect(me.parse(confirmed.body)).toEqual({
      kind: 'student',
      firstName: 'Ansh',
      fullName: 'Ansh Kumar Sonkar',
      enrollment: 'E23CSEU2281',
      course: 'B.Tech CSE',
      year: 4,
      maskedEmail: 'E••••••@bennett.edu.in',
      rideNameStyle: 'first_initial',
      visibility: { photo: true, course: true, year: true, interests: false },
      blockedCount: 0,
    });

    const active = await h.getSession(token).expect(200);
    expect(active.body).toEqual({ status: 'active', me: confirmed.body });

    const { rows } = await h.ownerPool.query(
      `SELECT a.status, l.author_id FROM identity.accounts a JOIN identity.author_links l ON l.account_id = a.id`,
    );
    expect(rows).toEqual([{ status: 'active', author_id: expect.any(String) }]);
  });

  it('uses the typed name when Microsoft gave none', async () => {
    const { token } = await h.signIn({ ...STUDENT, name: undefined });
    const pending = await h.getSession(token);
    expect(pending.body.details.fullName).toBeNull();
    const confirmed = await h.confirm(token, { fullName: '  Priya Verma ', rideNameStyle: 'first' }).expect(200);
    expect(confirmed.body).toMatchObject({ fullName: 'Priya Verma', firstName: 'Priya' });
  });

  it('confirming twice is forbidden', async () => {
    const { token } = await h.signIn(STUDENT);
    await h.confirm(token, { fullName: 'X', rideNameStyle: 'first' }).expect(200);
    const again = await h.confirm(token, { fullName: 'X', rideNameStyle: 'first' }).expect(403);
    expect(again.body.error.code).toBe('forbidden');
  });

  it('confirm needs a session and a valid body', async () => {
    await h.confirm(undefined, { fullName: 'X', rideNameStyle: 'first' }).expect(401);
    const { token } = await h.signIn(STUDENT);
    await h.confirm(token, { fullName: '', rideNameStyle: 'first' }).expect(400);
    await h.confirm(token, { fullName: 'X', rideNameStyle: 'nickname' }).expect(400);
  });
});

describe('staff sign-up', () => {
  it('has no enrollment, course or year', async () => {
    const { res, token } = await h.signIn(STAFF);
    expect(res.headers.location).toBe(`${WEB_ORIGIN}/sign-in`);
    const pending = await h.getSession(token);
    expect(pending.body).toEqual({
      status: 'pending',
      details: { kind: 'staff', fullName: 'Rahul Sharma', enrollment: null, course: null, year: null },
    });
    const confirmed = await h.confirm(token, { fullName: 'X', rideNameStyle: 'first' }).expect(200);
    expect(confirmed.body).toMatchObject({
      kind: 'staff',
      firstName: 'Rahul',
      enrollment: null,
      course: null,
      year: null,
      maskedEmail: 'r••••••@bennett.edu.in',
    });
  });
});

describe('returning user', () => {
  it('an active account goes straight to /', async () => {
    await h.signUpActive(STUDENT);
    const { res, token } = await h.signIn(STUDENT);
    expect(res.headers.location).toBe(`${WEB_ORIGIN}/`);
    expect((await h.getSession(token)).body.status).toBe('active');
    const { rows } = await h.ownerPool.query('SELECT count(*)::int AS n FROM identity.accounts');
    expect(rows[0].n).toBe(1);
  });

  it('an unknown programme code shows Other', async () => {
    const { token } = await h.signIn({ ...STUDENT, oid: 'oid-2', preferred_username: 'S24LAWX0007@bennett.edu.in' });
    expect((await h.getSession(token)).body.details).toMatchObject({ course: 'Other', year: 3, enrollment: 'S24LAWX0007' });
  });
});

describe('sessions', () => {
  it('lasts a fixed 30 days in the cookie and in Redis, and stores only the hash', async () => {
    const { res, token } = await h.signIn(STUDENT);
    const line = setCookieLine(res, 'circle_session')!;
    expect(line).toMatch(new RegExp(`Max-Age=${SESSION_TTL_SEC}`));
    expect(line).toMatch(/Path=\//);
    expect(line).toMatch(/HttpOnly/);
    expect(line).toMatch(/SameSite=Lax/);
    expect(line).not.toMatch(/Secure/); // http API origin in tests

    const ttl = await h.redis.ttl(`sess:${hashToken(token!)}`);
    expect(ttl).toBeGreaterThan(SESSION_TTL_SEC - 10);
    expect(ttl).toBeLessThanOrEqual(SESSION_TTL_SEC);
    expect(await h.redis.exists(`sess:${token}`)).toBe(0);

    // Using the session does not extend it.
    await h.redis.expire(`sess:${hashToken(token!)}`, 100);
    await h.getSession(token).expect(200);
    expect(await h.redis.ttl(`sess:${hashToken(token!)}`)).toBeLessThanOrEqual(100);
  });

  it('no cookie or an unknown token is signed out', async () => {
    expect((await h.getSession()).body).toEqual({ status: 'signed_out' });
    const res = await h.getSession('not-a-real-token');
    expect(res.body).toEqual({ status: 'signed_out' });
    expect(setCookieLine(res, 'circle_session')).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  it('sign out ends the current session', async () => {
    const token = await h.signUpActive();
    await h.post('/auth/signout', token).expect(204);
    expect((await h.getSession(token)).body).toEqual({ status: 'signed_out' });
  });

  it('sign out from all devices ends every session of the account', async () => {
    const a = await h.signUpActive();
    const { token: b } = await h.signIn(STUDENT);
    const { token: other } = await h.signIn(STAFF);
    expect((await h.getSession(b)).body.status).toBe('active');

    await h.post('/auth/signout-all', a).expect(204);
    expect((await h.getSession(a)).body.status).toBe('signed_out');
    expect((await h.getSession(b)).body.status).toBe('signed_out');
    expect((await h.getSession(other)).body.status).toBe('pending');
  });

  it('sign out from all devices needs a session', async () => {
    await h.post('/auth/signout-all').expect(401);
  });

  it('a suspended account loses its sessions and cannot sign in', async () => {
    const token = await h.signUpActive();
    const id = (await h.ownerPool.query('SELECT id FROM identity.accounts')).rows[0].id;
    await h.accounts.changeStatus(id, 'suspended');

    expect((await h.getSession(token)).body).toEqual({ status: 'signed_out' });
    expect(await h.redis.exists(`acct_sess:${id}`)).toBe(0);

    const { res, token: fresh } = await h.signIn(STUDENT);
    expect(res.headers.location).toBe(`${WEB_ORIGIN}/sign-in?error=suspended`);
    expect(fresh).toBeUndefined();
  });

  it('a deactivated account cannot sign in', async () => {
    await h.signUpActive();
    const id = (await h.ownerPool.query('SELECT id FROM identity.accounts')).rows[0].id;
    await h.accounts.changeStatus(id, 'deactivated');
    const { res } = await h.signIn(STUDENT);
    expect(res.headers.location).toBe(`${WEB_ORIGIN}/sign-in?error=failed`);
  });
});
