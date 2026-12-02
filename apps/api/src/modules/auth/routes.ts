import { Router, type CookieOptions, type Response } from 'express';
import { z } from 'zod';
import { confirmDetailsInput, type ConfirmDetailsInput } from '@circle/shared';
import { rateLimit, type RateLimitStore } from '../../http/rateLimit';
import { validate } from '../../http/validate';
import { FLOW_TTL_SEC } from './flowStore';
import { devUserOf, FLOW_COOKIE, FLOW_COOKIE_PATH, readCookie, SESSION_COOKIE, sessionTokenOf } from './http';
import type { AuthService, CallbackQuery } from './service';
import { SESSION_TTL_SEC } from './sessions';

/** Microsoft's redirect. Only bounds sizes; missing or wrong values become a `failed` sign-in. */
const callbackQuery = z.object({
  state: z.string().max(512).optional(),
  code: z.string().max(8192).optional(),
  error: z.string().max(256).optional(),
});

/** Mounted at `AUTH_BASE_PATH` (`/api/auth`). HTTP only: cookies, redirects and status codes. Rules live in the service. */
export function authRouter(deps: { auth: AuthService; rateLimits: RateLimitStore; secureCookies: boolean }): Router {
  const { auth, rateLimits } = deps;
  const router = Router();
  const base: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: deps.secureCookies };
  const session = { ...base, path: '/' };
  const flow = { ...base, path: FLOW_COOKIE_PATH };
  const limit = (name: string) => rateLimit(rateLimits, { name, max: 20, windowSec: 60 });

  const clearSession = (res: Response) => res.clearCookie(SESSION_COOKIE, session);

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
    const result = await auth.completeSignIn(readCookie(req, FLOW_COOKIE), req.query as CallbackQuery);
    if (result.flowConsumed) res.clearCookie(FLOW_COOKIE, flow);
    if (result.ok) res.cookie(SESSION_COOKIE, result.token, { ...session, maxAge: SESSION_TTL_SEC * 1000 });
    res.redirect(302, result.redirectTo);
  });

  router.get('/session', async (req, res) => {
    const token = sessionTokenOf(req);
    const result = await auth.getSession(token, devUserOf(req));
    if (token && result.status === 'signed_out') clearSession(res);
    res.json(result);
  });

  router.post('/confirm', validate({ body: confirmDetailsInput }), async (req, res) => {
    res.json(await auth.confirm(sessionTokenOf(req), req.body as ConfirmDetailsInput));
  });

  router.post('/signout', async (req, res) => {
    await auth.signOut(sessionTokenOf(req));
    clearSession(res);
    res.sendStatus(204);
  });

  router.post('/signout-all', async (req, res) => {
    await auth.signOutAll(sessionTokenOf(req));
    clearSession(res);
    res.sendStatus(204);
  });

  return router;
}
