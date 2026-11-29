import { Router, type CookieOptions, type Request, type Response } from 'express';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { confirmDetailsInput, type ConfirmDetailsInput } from '@circle/shared';
import { rateLimit } from '../../http/rateLimit';
import { validate } from '../../http/validate';
import { FLOW_TTL_SEC } from './flowStore';
import type { AuthService, CallbackQuery } from './service';
import { SESSION_TTL_SEC } from './sessions';

export const SESSION_COOKIE = 'circle_session';
export const FLOW_COOKIE = 'circle_oauth';
const FLOW_COOKIE_PATH = '/auth/microsoft';

/** Microsoft's redirect. Only bounds sizes; missing or wrong values become a `failed` sign-in. */
const callbackQuery = z.object({
  state: z.string().max(512).optional(),
  code: z.string().max(8192).optional(),
  error: z.string().max(256).optional(),
});

/** A cookie's value only if it's a non-empty string. cookie-parser turns `j:{...}` values into objects. */
function readCookie(req: Request, name: string): string | undefined {
  const value: unknown = req.cookies?.[name];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** HTTP only: cookies, redirects and status codes. Rules live in the service. */
export function authRouter(deps: { auth: AuthService; redis: Redis; secureCookies: boolean }): Router {
  const { auth, redis } = deps;
  const router = Router();
  const base: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: deps.secureCookies };
  const session = { ...base, path: '/' };
  const flow = { ...base, path: FLOW_COOKIE_PATH };
  const limit = (name: string) => rateLimit(redis, { name, max: 20, windowSec: 60 });

  const clearSession = (res: Response) => res.clearCookie(SESSION_COOKIE, session);
  const sessionToken = (req: Request) => readCookie(req, SESSION_COOKIE);

  // Every auth response carries session state or a one-time redirect: never cache any of them.
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.get('/microsoft/start', limit('auth_start'), async (_req, res) => {
    const { state, url } = await auth.startSignIn();
    res.cookie(FLOW_COOKIE, state, { ...flow, maxAge: FLOW_TTL_SEC * 1000 });
    res.redirect(302, url);
  });

  router.get('/microsoft/callback', limit('auth_callback'), validate({ query: callbackQuery }), async (req, res) => {
    const result = await auth.completeSignIn(readCookie(req, FLOW_COOKIE), res.locals.query as CallbackQuery);
    if (result.flowConsumed) res.clearCookie(FLOW_COOKIE, flow);
    if (result.ok) res.cookie(SESSION_COOKIE, result.token, { ...session, maxAge: SESSION_TTL_SEC * 1000 });
    res.redirect(302, result.redirectTo);
  });

  router.get('/session', async (req, res) => {
    const token = sessionToken(req);
    const result = await auth.getSession(token);
    if (token && result.status === 'signed_out') clearSession(res);
    res.json(result);
  });

  router.post('/confirm', validate({ body: confirmDetailsInput }), async (req, res) => {
    res.json(await auth.confirm(sessionToken(req), res.locals.body as ConfirmDetailsInput));
  });

  router.post('/signout', async (req, res) => {
    await auth.signOut(sessionToken(req));
    clearSession(res);
    res.sendStatus(204);
  });

  router.post('/signout-all', async (req, res) => {
    await auth.signOutAll(sessionToken(req));
    clearSession(res);
    res.sendStatus(204);
  });

  return router;
}
