import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import type { Express } from 'express';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from 'jose';
import request from 'supertest';
import { createApp } from '../src/app';
import type { AuthMode } from '../src/config';
import { createPgExpiringStores, createPgRepositories, createServices } from '../src/container';
import { createPool } from '../src/db/pool';
import { createLogger } from '../src/log';
import { createDiskObjectStore } from '../src/modules/media';
import { BENNETT_TENANT_ID, createMicrosoftClient, MICROSOFT_ISSUER } from '../src/modules/auth/microsoft';
import { testEnv } from './env';

export const PUBLIC_ORIGIN = 'http://localhost:5173';
export const CLIENT_ID = 'test-client-id';
/** The clock's start (and where `reset()` puts it back): Nov 2026, so batch 2023 is in year 4. */
export const NOW = new Date('2026-11-15T10:00:00Z');

export const STUDENT = { oid: 'oid-student-0001', preferred_username: 'E23CSEU2281@bennett.edu.in', name: 'Ansh Kumar Sonkar' };
export const STAFF = { oid: 'oid-staff-0001', preferred_username: 'rahul.sharma@bennett.edu.in', name: 'Rahul Sharma' };

type Claims = Record<string, unknown>;

/** A stand-in for Microsoft: our own RSA key, a local JWKS, and a token endpoint that checks PKCE. */
async function createFakeMicrosoft() {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const issued = new Map<string, { idToken: string; challenge: string }>();
  let n = 0;

  const fakeFetch: typeof fetch = async (_input, init) => {
    const form = new URLSearchParams(String(init?.body));
    const entry = issued.get(form.get('code') ?? '');
    const verifier = form.get('code_verifier') ?? '';
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    if (!entry || entry.challenge !== challenge || form.get('client_id') !== CLIENT_ID) {
      return Response.json({ error: 'invalid_grant' }, { status: 400 });
    }
    issued.delete(form.get('code')!);
    return Response.json({ id_token: entry.idToken, token_type: 'Bearer' });
  };

  return {
    client: createMicrosoftClient({
      clientId: CLIENT_ID,
      clientSecret: 'test-secret',
      fetch: fakeFetch,
      jwks: createLocalJWKSet({ keys: [jwk] }),
    }),
    /** Signs an id_token like Microsoft would. Override any claim, or sign with another key. */
    async idToken(claims: Claims, opts: { key?: CryptoKey; expiresIn?: string | number } = {}) {
      // Real time here: token expiry is checked against the real clock, not the app's fixed NOW.
      return new SignJWT({ iss: MICROSOFT_ISSUER, aud: CLIENT_ID, tid: BENNETT_TENANT_ID, ...claims })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
        .setIssuedAt()
        .setExpirationTime(opts.expiresIn ?? '1h')
        .sign(opts.key ?? privateKey);
    },
    /** Hands out a one-time code that redeems to `idToken` only with the matching PKCE verifier. */
    issueCode(idToken: string, challenge: string): string {
      const code = `code-${++n}`;
      issued.set(code, { idToken, challenge });
      return code;
    },
  };
}

export function cookieFrom(res: request.Response, name: string): string | undefined {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const line = raw?.find((c) => c.startsWith(`${name}=`));
  return line?.split(';')[0]?.slice(name.length + 1) || undefined;
}

export function setCookieLine(res: request.Response, name: string): string | undefined {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return raw?.find((c) => c.startsWith(`${name}=`));
}

/**
 * The real app on Postgres (circle_identity and circle_content pools), with a fake Microsoft and
 * a clock that stays at NOW unless a test moves it. `microsoft: false` builds it as if
 * MICROSOFT_CLIENT_ID/SECRET were not set.
 */
export async function createHarness(opts: { authMode?: AuthMode; microsoft?: boolean } = {}) {
  const logLines: string[] = [];
  const logStream = new Writable({
    write(chunk, _enc, cb) {
      logLines.push(String(chunk));
      cb();
    },
  });
  const log = createLogger('debug', logStream);
  const identityPool = createPool(testEnv.identityDatabaseUrl);
  const contentPool = createPool(testEnv.contentDatabaseUrl);
  const ownerPool = createPool(testEnv.databaseUrl);
  let nowMs = NOW.getTime();
  const clock = {
    now: () => new Date(nowMs),
    advance(ms: number) {
      nowMs += ms;
    },
  };
  const stores = createPgExpiringStores(identityPool, clock.now);
  const ms = await createFakeMicrosoft();
  const config = { PUBLIC_ORIGIN, AUTH_MODE: opts.authMode ?? 'off' } as const;
  const repos = createPgRepositories({ identity: identityPool, content: contentPool });
  // Photos as on localhost: files in a temp folder, the dev upload route and `/media/*`.
  const mediaDir = mkdtempSync(path.join(tmpdir(), 'circle-media-'));
  const objects = createDiskObjectStore(mediaDir, clock.now);
  const services = createServices({
    repos,
    stores,
    microsoft: opts.microsoft === false ? null : ms.client,
    config,
    objects,
    log,
    now: clock.now,
  });
  const app: Express = createApp({ config, services, rateLimits: stores.rateLimits, localMedia: objects, log });

  /** GET /api/auth/microsoft/start, returning what the browser and Microsoft would see. */
  async function start() {
    const res = await request(app).get('/api/auth/microsoft/start');
    const url = new URL(res.headers.location ?? '');
    return {
      res,
      url,
      state: url.searchParams.get('state')!,
      nonce: url.searchParams.get('nonce')!,
      challenge: url.searchParams.get('code_challenge')!,
      flowCookie: cookieFrom(res, 'circle_oauth')!,
    };
  }

  function callback(query: Record<string, string>, flowCookie?: string) {
    const req = request(app).get('/api/auth/microsoft/callback').query(query);
    return flowCookie ? req.set('Cookie', `circle_oauth=${flowCookie}`) : req;
  }

  /** The whole browser round trip. Returns the callback response and the session token, if any. */
  async function signIn(claims: Claims, tokenOpts: Parameters<typeof ms.idToken>[1] = {}) {
    const s = await start();
    const idToken = await ms.idToken({ nonce: s.nonce, ...claims }, tokenOpts);
    const code = ms.issueCode(idToken, s.challenge);
    const res = await callback({ state: s.state, code }, s.flowCookie);
    return { res, token: cookieFrom(res, 'circle_session') };
  }

  const withSession = (token?: string) => (token ? { Cookie: `circle_session=${token}` } : {});
  const getSession = (token?: string) => request(app).get('/api/auth/session').set(withSession(token));
  const get = (path: string, token?: string) => request(app).get(path).set(withSession(token));
  const post = (path: string, token?: string) =>
    request(app).post(path).set('Origin', PUBLIC_ORIGIN).set(withSession(token));
  const confirm = (token: string | undefined, body: object) => post('/api/auth/confirm', token).send(body);

  /** Sign in and confirm details, leaving an active account and a live session. */
  async function signUpActive(user: Claims = STUDENT) {
    const { token } = await signIn(user);
    await confirm(token, { fullName: 'Typed Name' }).expect(200);
    return token!;
  }

  return {
    app,
    /** The app's logger (lines land in `logLines`), for building a variant app in a test. */
    log,
    /** The app's config, likewise. */
    config,
    ms,
    clock,
    stores,
    identityPool,
    /** As circle_content (what the API and the content CLIs connect as). */
    contentPool,
    ownerPool,
    repos,
    services,
    /** The temp folder photos are stored in. */
    mediaDir,
    accounts: services.accounts,
    auth: services.auth,
    logLines,
    start,
    callback,
    signIn,
    getSession,
    get,
    post,
    confirm,
    signUpActive,
    async reset() {
      await ownerPool.query(
        `TRUNCATE content.post_media, content.listing_photos, content.media,
                  content.dm_hidden, content.dm_reads, content.dm_messages, content.dm_conversations, content.listings,
                  content.match_chat_reads, content.match_chat_messages, content.match_requests, content.matches, content.ride_chat_reads, content.ride_chat_messages, content.ride_requests, content.rides,
                  content.lost_photos, content.lost_item_photos, content.lost_items, content.notifications, content.notification_settings,
                  content.poll_votes, content.poll_options, content.polls,
                  content.reply_upvotes, content.replies,
                  content.post_saves, content.post_upvotes, content.posts,
                  identity.sessions, identity.sign_in_flows, identity.rate_limits,
                  identity.account_days, identity.admin_visits,
                  identity.author_links, identity.accounts, stats.counts, stats.aws_cost`,
      );
      nowMs = NOW.getTime();
      logLines.length = 0;
    },
    async close() {
      await Promise.all([identityPool.end(), contentPool.end(), ownerPool.end()]);
      rmSync(mediaDir, { recursive: true, force: true });
    },
  };
}

export type Harness = Awaited<ReturnType<typeof createHarness>>;
