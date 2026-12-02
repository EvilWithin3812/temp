import { Router, type RequestHandler } from 'express';
import { visibilityPatch, type VisibilityPatch } from '@circle/shared';
import { AppError } from '../../http/errors';
import { accountRateLimit, type RateLimitStore } from '../../http/rateLimit';
import { validate } from '../../http/validate';
import type { AccountsService } from './service';

const VISIBILITY = '/visibility';

/**
 * Mounted at `/api/me`, for `/visibility` only (other `/me/*` routes belong to their modules, so
 * each request signs in once). Signed in; changes are limited per account. Reads `req.user` (set
 * by `requireUser`) directly: accounts doesn't import auth, which depends on it.
 */
export function meRouter(accounts: AccountsService, requireUser: RequestHandler, rateLimits: RateLimitStore): Router {
  const router = Router();
  router.use(VISIBILITY, requireUser);
  const limit = accountRateLimit(rateLimits, { name: 'me-visibility', max: 60, windowSec: 60 * 60 });

  router.put(VISIBILITY, validate({ body: visibilityPatch }), limit, async (req, res) => {
    if (!req.user) throw new AppError('unauthorized', 'Sign in to continue.');
    res.json(await accounts.updateVisibility(req.user.accountId, req.body as VisibilityPatch));
  });

  return router;
}
