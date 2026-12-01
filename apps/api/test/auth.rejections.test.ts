import { generateKeyPair } from 'jose';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cookieFrom, createHarness, setCookieLine, STUDENT, PUBLIC_ORIGIN, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
beforeEach(() => h.reset());
afterAll(() => h.close());

const flowStored = async (state: string) =>
  (await h.ownerPool.query('SELECT 1 FROM identity.sign_in_flows WHERE state = $1', [state])).rowCount === 1;

const failedWith = (code: string) => `${PUBLIC_ORIGIN}/sign-in?error=${code}`;

async function expectNoAccountOrSession(res: Response) {
  expect(cookieFrom(res, 'circle_session')).toBeUndefined();
  const { rows } = await h.ownerPool.query('SELECT count(*)::int AS n FROM identity.accounts');
  expect(rows[0].n).toBe(0);
}

describe('callback rejections', () => {
  it('state that does not match the cookie → failed', async () => {
    const s = await h.start();
    const code = h.ms.issueCode(await h.ms.idToken({ ...STUDENT, nonce: s.nonce }), s.challenge);
    const res = await h.callback({ state: s.state, code }, 'some-other-state');
    expect(res.headers.location).toBe(failedWith('failed'));
    await expectNoAccountOrSession(res);
  });

  it('missing flow cookie → failed', async () => {
    const s = await h.start();
    const code = h.ms.issueCode(await h.ms.idToken({ ...STUDENT, nonce: s.nonce }), s.challenge);
    const res = await h.callback({ state: s.state, code });
    expect(res.headers.location).toBe(failedWith('failed'));
    await expectNoAccountOrSession(res);
  });

  it('a state can be used only once', async () => {
    const s = await h.start();
    const first = h.ms.issueCode(await h.ms.idToken({ ...STUDENT, nonce: s.nonce }), s.challenge);
    const ok = await h.callback({ state: s.state, code: first }, s.flowCookie);
    expect(ok.headers.location).toBe(`${PUBLIC_ORIGIN}/sign-in`);

    const second = h.ms.issueCode(await h.ms.idToken({ ...STUDENT, nonce: s.nonce }), s.challenge);
    const replay = await h.callback({ state: s.state, code: second }, s.flowCookie);
    expect(replay.headers.location).toBe(failedWith('failed'));
    expect(cookieFrom(replay, 'circle_session')).toBeUndefined();
  });

  it('missing code → failed', async () => {
    const s = await h.start();
    const res = await h.callback({ state: s.state }, s.flowCookie);
    expect(res.headers.location).toBe(failedWith('failed'));
  });

  it('a code redeemed without the right PKCE verifier → failed', async () => {
    const s = await h.start();
    const code = h.ms.issueCode(await h.ms.idToken({ ...STUDENT, nonce: s.nonce }), 'wrong-challenge');
    const res = await h.callback({ state: s.state, code }, s.flowCookie);
    expect(res.headers.location).toBe(failedWith('failed'));
    await expectNoAccountOrSession(res);
  });

  it('user cancels at Microsoft → cancelled', async () => {
    const s = await h.start();
    const res = await h.callback({ state: s.state, error: 'access_denied', error_description: 'cancelled' }, s.flowCookie);
    expect(res.headers.location).toBe(failedWith('cancelled'));
  });

  it('cancelling consumes the flow and clears its cookie', async () => {
    const s = await h.start();
    const res = await h.callback({ state: s.state, error: 'access_denied' }, s.flowCookie);
    expect(setCookieLine(res, 'circle_oauth')).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect(await flowStored(s.state)).toBe(false);
  });

  it.each([
    ['a state that does not match the cookie', (state: string) => ({ state: `${state}x`, error: 'access_denied' })],
    ['no state', () => ({ error: 'access_denied' })],
  ])('an error with %s → failed, and the sign-in in progress survives', async (_label, query) => {
    const s = await h.start();
    const res = await h.callback(query(s.state), s.flowCookie);
    expect(res.headers.location).toBe(failedWith('failed'));
    expect(setCookieLine(res, 'circle_oauth')).toBeUndefined();
    expect(await flowStored(s.state)).toBe(true);

    // The real sign-in still completes.
    const code = h.ms.issueCode(await h.ms.idToken({ ...STUDENT, nonce: s.nonce }), s.challenge);
    const ok = await h.callback({ state: s.state, code }, s.flowCookie);
    expect(ok.headers.location).toBe(`${PUBLIC_ORIGIN}/sign-in`);
    expect(cookieFrom(ok, 'circle_session')).toBeTruthy();
  });

  it('a state mismatch with a code leaves the flow cookie alone too', async () => {
    const s = await h.start();
    const res = await h.callback({ state: 'attacker-state', code: 'attacker-code' }, s.flowCookie);
    expect(res.headers.location).toBe(failedWith('failed'));
    expect(setCookieLine(res, 'circle_oauth')).toBeUndefined();
  });

  it('a malformed flow cookie → failed, never a 500', async () => {
    const s = await h.start();
    const res = await h.callback({ state: s.state, code: 'x' }, 'j:{"a":1}');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(failedWith('failed'));
  });

  it('any other Microsoft error → failed', async () => {
    const s = await h.start();
    const res = await h.callback({ state: s.state, error: 'server_error' }, s.flowCookie);
    expect(res.headers.location).toBe(failedWith('failed'));
  });

  it('an id_token signed by another key → failed', async () => {
    const { privateKey } = await generateKeyPair('RS256');
    const { res } = await h.signIn(STUDENT, { key: privateKey });
    expect(res.headers.location).toBe(failedWith('failed'));
    await expectNoAccountOrSession(res);
  });

  it.each([
    ['wrong issuer', { iss: 'https://login.microsoftonline.com/common/v2.0' }, 'id_token_invalid'],
    ['wrong audience', { aud: 'someone-elses-app' }, 'id_token_invalid'],
    ['wrong tenant', { tid: '72f988bf-86f1-41af-91ab-2d7cd011db47' }, 'tenant'],
    ['wrong nonce', { nonce: 'not-the-nonce' }, 'nonce'],
    ['no oid', { oid: undefined }, 'oid_missing'],
  ])('%s → failed', async (_label, override, detail) => {
    const { res } = await h.signIn({ ...STUDENT, ...override });
    expect(res.headers.location).toBe(failedWith('failed'));
    expect(h.logLines.join('')).toContain(`"detail":"${detail}"`);
    await expectNoAccountOrSession(res);
  });

  it('an expired id_token → failed', async () => {
    const { res } = await h.signIn(STUDENT, { expiresIn: Math.floor(Date.now() / 1000) - 3600 });
    expect(res.headers.location).toBe(failedWith('failed'));
    await expectNoAccountOrSession(res);
  });

  it.each([
    ['another domain', 'e23cseu2281@gmail.com'],
    ['a look-alike domain', 'e23cseu2281@notbennett.edu.in.evil.com'],
    ['a guest in the tenant', 'someone_outlook.com#EXT#@bennettuniversity.onmicrosoft.com'],
  ])('%s → not_bennett', async (_label, preferred_username) => {
    const { res } = await h.signIn({ ...STUDENT, preferred_username });
    expect(res.headers.location).toBe(failedWith('not_bennett'));
    await expectNoAccountOrSession(res);
  });

  it('no preferred_username → not_bennett', async () => {
    const { res } = await h.signIn({ ...STUDENT, preferred_username: undefined });
    expect(res.headers.location).toBe(failedWith('not_bennett'));
  });

  it('an oversized query is a clean 400, never a 500', async () => {
    const res = await h.callback({ state: 'x'.repeat(2000) });
    expect(res.status).toBe(400);
  });
});
