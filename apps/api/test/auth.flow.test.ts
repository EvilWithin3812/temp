import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { authSession, me } from '@circle/shared';
import { hashToken, SESSION_TTL_SEC } from '../src/modules/auth/sessions';
import { BENNETT_TENANT_ID } from '../src/modules/auth/microsoft';
import { CLIENT_ID, createHarness, NOW, setCookieLine, STAFF, STUDENT, PUBLIC_ORIGIN, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
beforeEach(() => h.reset());
afterAll(() => h.close());

/** Session rows of the account, read straight from identity.sessions. */
const sessionsOf = async (accountId: string) =>
  (await h.ownerPool.query('SELECT token_hash FROM identity.sessions WHERE account_id = $1', [accountId])).rows;

describe('GET /api/auth/microsoft/start', () => {
  it('redirects to Bennett’s Microsoft tenant with PKCE and binds the flow to the browser', async () => {
    const s = await h.start();
    expect(s.res.status).toBe(302);
    expect(`${s.url.origin}${s.url.pathname}`).toBe(
      `https://login.microsoftonline.com/${BENNETT_TENANT_ID}/oauth2/v2.0/authorize`,
    );
    const p = s.url.searchParams;
    expect(p.get('client_id')).toBe(CLIENT_ID);
    expect(p.get('response_type')).toBe('code');
    expect(p.get('redirect_uri')).toBe(`${PUBLIC_ORIGIN}/api/auth/microsoft/callback`);
    expect(p.get('response_mode')).toBe('query');
    expect(p.get('scope')).toBe('openid profile email');
    expect(p.get('code_challenge_method')).toBe('S256');
    expect(p.get('prompt')).toBe('select_account');
    expect(s.state).toMatch(/^[\w-]{43}$/);
    expect(s.nonce).toMatch(/^[\w-]{43}$/);

    expect(s.flowCookie).toBe(s.state);
    const line = setCookieLine(s.res, 'circle_oauth')!;
    expect(line).toMatch(/Path=\/api\/auth\/microsoft/);
    expect(line).toMatch(/HttpOnly/);
    expect(line).toMatch(/SameSite=Lax/);
    expect(line).toMatch(/Max-Age=600/);

    const { rows } = await h.ownerPool.query('SELECT nonce, verifier, expires_at FROM identity.sign_in_flows WHERE state = $1', [
      s.state,
    ]);
    expect(rows).toEqual([{ nonce: s.nonce, verifier: expect.any(String), expires_at: new Date(NOW.getTime() + 600_000) }]);
  });
});

describe('new student sign-up', () => {
  it('start → callback → pending → confirm → active me', async () => {
    const { res, token } = await h.signIn(STUDENT);
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(`${PUBLIC_ORIGIN}/sign-in`);
    expect(token).toBeTruthy();
    // The flow cookie is cleared.
    expect(setCookieLine(res, 'circle_oauth')).toMatch(/Expires=Thu, 01 Jan 1970/);

    const pending = await h.getSession(token).expect(200);
    expect(authSession.parse(pending.body)).toEqual({
      status: 'pending',
      details: { kind: 'student', fullName: 'Ansh Kumar Sonkar', enrollment: 'E23CSEU2281', course: 'B.Tech CSE', year: 4 },
    });

    const confirmed = await h.confirm(token, { fullName: 'Someone Else' }).expect(200);
    expect(me.parse(confirmed.body)).toEqual({
      kind: 'student',
      firstName: 'Ansh',
      fullName: 'Ansh Kumar Sonkar',
      enrollment: 'E23CSEU2281',
      course: 'B.Tech CSE',
      year: 4,
      maskedEmail: 'E••••••@bennett.edu.in',
      visibility: { photo: true, course: true, year: true, interests: false },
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
    const confirmed = await h.confirm(token, { fullName: '  Priya Verma ' }).expect(200);
    expect(confirmed.body).toMatchObject({ fullName: 'Priya Verma', firstName: 'Priya' });
  });

  it('confirming twice is forbidden', async () => {
    const { token } = await h.signIn(STUDENT);
    await h.confirm(token, { fullName: 'X' }).expect(200);
    const again = await h.confirm(token, { fullName: 'X' }).expect(403);
    expect(again.body.error.code).toBe('forbidden');
  });

  it('confirm needs a session and a valid body', async () => {
    await h.confirm(undefined, { fullName: 'X' }).expect(401);
    const { token } = await h.signIn(STUDENT);
    await h.confirm(token, { fullName: '' }).expect(400);
    await h.confirm(token, {}).expect(400);
  });
});

describe('staff sign-up', () => {
  it('has no enrollment, course or year', async () => {
    const { res, token } = await h.signIn(STAFF);
    expect(res.headers.location).toBe(`${PUBLIC_ORIGIN}/sign-in`);
    const pending = await h.getSession(token);
    expect(pending.body).toEqual({
      status: 'pending',
      details: { kind: 'staff', fullName: 'Rahul Sharma', enrollment: null, course: null, year: null },
    });
    const confirmed = await h.confirm(token, { fullName: 'X' }).expect(200);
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
    expect(res.headers.location).toBe(`${PUBLIC_ORIGIN}/`);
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
  it('lasts a fixed 30 days in the cookie and in the database, and stores only the hash', async () => {
    const { res, token } = await h.signIn(STUDENT);
    const line = setCookieLine(res, 'circle_session')!;
    expect(line).toMatch(new RegExp(`Max-Age=${SESSION_TTL_SEC}`));
    expect(line).toMatch(/Path=\//);
    expect(line).toMatch(/HttpOnly/);
    expect(line).toMatch(/SameSite=Lax/);
    expect(line).not.toMatch(/Secure/); // http public origin in tests

    const stored = async () =>
      (await h.ownerPool.query('SELECT token_hash, expires_at FROM identity.sessions')).rows as { token_hash: string; expires_at: Date }[];
    const expiresAt = new Date(NOW.getTime() + SESSION_TTL_SEC * 1000);
    expect(await stored()).toEqual([{ token_hash: hashToken(token!), expires_at: expiresAt }]);

    // Using the session does not extend it, and it ends after 30 days.
    h.clock.advance(SESSION_TTL_SEC * 1000 - 1000);
    expect((await h.getSession(token).expect(200)).body.status).toBe('pending');
    expect((await stored())[0]!.expires_at).toEqual(expiresAt);
    h.clock.advance(1000);
    expect((await h.getSession(token)).body).toEqual({ status: 'signed_out' });
  });

  it('no cookie or an unknown token is signed out', async () => {
    expect((await h.getSession()).body).toEqual({ status: 'signed_out' });
    const res = await h.getSession('not-a-real-token');
    expect(res.body).toEqual({ status: 'signed_out' });
    expect(setCookieLine(res, 'circle_session')).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  it('sign out ends the current session', async () => {
    const token = await h.signUpActive();
    await h.post('/api/auth/signout', token).expect(204);
    expect((await h.getSession(token)).body).toEqual({ status: 'signed_out' });
  });

  it('sign out from all devices ends every session of the account', async () => {
    const a = await h.signUpActive();
    const { token: b } = await h.signIn(STUDENT);
    const { token: other } = await h.signIn(STAFF);
    expect((await h.getSession(b)).body.status).toBe('active');

    await h.post('/api/auth/signout-all', a).expect(204);
    expect((await h.getSession(a)).body.status).toBe('signed_out');
    expect((await h.getSession(b)).body.status).toBe('signed_out');
    expect((await h.getSession(other)).body.status).toBe('pending');
  });

  it('sign out from all devices needs a session', async () => {
    await h.post('/api/auth/signout-all').expect(401);
  });

  it('a suspended account loses its sessions and cannot sign in', async () => {
    const token = await h.signUpActive();
    const id = (await h.ownerPool.query('SELECT id FROM identity.accounts')).rows[0].id;
    await h.accounts.changeStatus(id, 'suspended');

    expect((await h.getSession(token)).body).toEqual({ status: 'signed_out' });
    expect(await sessionsOf(id)).toEqual([]);

    const { res, token: fresh } = await h.signIn(STUDENT);
    expect(res.headers.location).toBe(`${PUBLIC_ORIGIN}/sign-in?error=suspended`);
    expect(fresh).toBeUndefined();
  });

  it.each(['suspended', 'deactivated'] as const)('becoming %s ends every session at once', async (to) => {
    const a = await h.signUpActive();
    const { token: b } = await h.signIn(STUDENT);
    const id = (await h.ownerPool.query('SELECT id FROM identity.accounts')).rows[0].id;
    await h.accounts.changeStatus(id, to);

    // Checked in the database directly: nothing has to read the session for it to be gone.
    expect(await sessionsOf(id)).toEqual([]);
    const { rows } = await h.ownerPool.query('SELECT 1 FROM identity.sessions WHERE token_hash = ANY($1)', [
      [hashToken(a), hashToken(b!)],
    ]);
    expect(rows).toEqual([]);
  });

  it('reactivating a suspended account does not touch sessions', async () => {
    await h.signUpActive();
    const id = (await h.ownerPool.query('SELECT id FROM identity.accounts')).rows[0].id;
    await h.accounts.changeStatus(id, 'suspended');
    const { token } = await h.signIn(STAFF);
    await h.accounts.changeStatus(id, 'active');
    expect((await h.getSession(token)).body.status).toBe('pending');
  });

  it('sign out from all devices works for a pending account', async () => {
    const { token } = await h.signIn(STUDENT);
    await h.post('/api/auth/signout-all', token).expect(204);
    expect((await h.getSession(token)).body.status).toBe('signed_out');
  });

  it('a malformed session cookie is signed out, never a 500', async () => {
    const res = await request(h.app).get('/api/auth/session').set('Cookie', 'circle_session=j:{"a":1}').expect(200);
    expect(res.body).toEqual({ status: 'signed_out' });
    await h.post('/api/auth/signout').set('Cookie', 'circle_session=j:{"a":1}').expect(204);
    await h.post('/api/auth/confirm').set('Cookie', 'circle_session=j:{"a":1}').send({ fullName: 'X' }).expect(401);
  });

  it('a deactivated account cannot sign in', async () => {
    await h.signUpActive();
    const id = (await h.ownerPool.query('SELECT id FROM identity.accounts')).rows[0].id;
    await h.accounts.changeStatus(id, 'deactivated');
    const { res } = await h.signIn(STUDENT);
    expect(res.headers.location).toBe(`${PUBLIC_ORIGIN}/sign-in?error=failed`);
  });
});

describe('requireActiveAccount', () => {
  const idOf = async () => (await h.ownerPool.query('SELECT id FROM identity.accounts')).rows[0].id as string;

  it('returns the viewer for an active session', async () => {
    const token = await h.signUpActive();
    const viewer = await h.auth.requireActiveAccount(token);
    const { rows } = await h.ownerPool.query('SELECT author_id FROM identity.author_links');
    expect(viewer).toEqual({ accountId: await idOf(), authorId: rows[0].author_id, kind: 'student', enrollment: 'E23CSEU2281' });
  });

  it('is 401 without a live session', async () => {
    await expect(h.auth.requireActiveAccount(undefined)).rejects.toMatchObject({ status: 401 });
    await expect(h.auth.requireActiveAccount('not-a-real-token')).rejects.toMatchObject({ status: 401 });
  });

  it('is 401 for a pending account, which keeps its session to confirm', async () => {
    const { token } = await h.signIn(STUDENT);
    await expect(h.auth.requireActiveAccount(token)).rejects.toMatchObject({ status: 401 });
    expect((await h.getSession(token)).body.status).toBe('pending');
  });

  it('is 401 for a suspended account and ends its sessions', async () => {
    const token = await h.signUpActive();
    const id = await idOf();
    // Straight to the database, as if the session outlived the status change.
    await h.ownerPool.query(`UPDATE identity.accounts SET status = 'suspended' WHERE id = $1`, [id]);
    await expect(h.auth.requireActiveAccount(token)).rejects.toMatchObject({ status: 401 });
    expect(await sessionsOf(id)).toEqual([]);
  });
});

describe('enrollment already taken by another Microsoft account', () => {
  it('rejects with enrollment_taken and logs no values', async () => {
    await h.signIn(STUDENT);
    const { res, token } = await h.signIn({ ...STUDENT, oid: 'oid-student-9999' });
    expect(res.headers.location).toBe(`${PUBLIC_ORIGIN}/sign-in?error=failed`);
    expect(token).toBeUndefined();
    const out = h.logLines.join('');
    expect(out).toContain('"detail":"enrollment_taken"');
    expect(out.toLowerCase()).not.toContain('e23cseu2281');
    expect(out).not.toContain('oid-student-9999');
  });
});
