import { Router, type RequestHandler } from 'express';
import { adminPeopleQuery, adminRange, type AdminPeopleQuery } from '@circle/shared';
import { z } from 'zod';
import { notFoundError } from '../../http/errorHandler';
import { AppError } from '../../http/errors';
import { validate } from '../../http/validate';
import type { Logger } from '../../log';
import { resolveRequestViewer, type AuthService } from '../auth';
import type { AdminService } from './service';

const rangeQuery = z.object({ range: adminRange.default('7d') });

/**
 * Admins only (`ADMIN_ACCOUNT_IDS`). Everyone else, signed in or not, gets exactly what an
 * unknown address gets (404 `not_found`), so nothing tells them the admin page exists. Each
 * admin request is recorded (`identity.admin_visits`, at most one row per 10 minutes) and logged as
 * `admin.view` with no identity: the enrollment number is half of the sign-in email, which never goes
 * into logs (CLAUDE.md golden rule 4).
 */
export function requireAdmin(deps: {
  auth: Pick<AuthService, 'resolveViewer'>;
  adminIds: ReadonlySet<string>;
  admin: Pick<AdminService, 'recordVisit'>;
  log: Logger;
}): RequestHandler {
  const { auth, adminIds, admin, log } = deps;
  return async (req, _res, next) => {
    let viewer;
    try {
      viewer = await resolveRequestViewer(auth, req);
    } catch (err) {
      if (err instanceof AppError) throw notFoundError();
      throw err;
    }
    if (!adminIds.has(viewer.accountId)) throw notFoundError();
    req.user = viewer;
    await admin.recordVisit(viewer);
    log.info('admin.view');
    next();
  };
}

/** Mounted at `/api/admin`. Read-only; every route behind `requireAdmin`. Shapes: packages/shared `stats.ts`. */
export function adminRouter(admin: AdminService, requireAdminMw: RequestHandler): Router {
  const router = Router();
  router.use(requireAdminMw);

  router.get('/overview', validate({ query: rangeQuery }), async (req, res) => {
    res.json(await admin.overview((req.query as unknown as z.infer<typeof rangeQuery>).range));
  });

  router.get('/people', validate({ query: adminPeopleQuery }), async (req, res) => {
    res.json(await admin.people(req.query as unknown as AdminPeopleQuery));
  });

  router.get('/activity', validate({ query: rangeQuery }), async (req, res) => {
    res.json(await admin.activity((req.query as unknown as z.infer<typeof rangeQuery>).range));
  });

  router.get('/system', async (_req, res) => {
    res.json(await admin.system());
  });

  return router;
}
