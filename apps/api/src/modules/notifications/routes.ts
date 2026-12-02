import { Router, type RequestHandler } from 'express';
import { notificationSettingsPatch, type NotificationSettings } from '@circle/shared';
import { accountRateLimit, type RateLimitStore } from '../../http/rateLimit';
import { validate } from '../../http/validate';
import { viewerOf } from '../auth';
import type { NotificationsService } from './service';

/** Mounted at `/api/notifications`. Signed in; everything is about the viewer's own bell. */
export function notificationsRouter(notifications: NotificationsService, requireUser: RequestHandler): Router {
  const router = Router();
  router.use(requireUser);

  router.get('/', async (req, res) => {
    res.json(await notifications.list(viewerOf(req)));
  });

  router.post('/read', async (req, res) => {
    await notifications.markAllRead(viewerOf(req));
    res.status(204).end();
  });

  return router;
}

const SETTINGS = '/notification-settings';

/**
 * Mounted at `/api/me`, beside the accounts router, for `/notification-settings` only (so each
 * request signs in once). Signed in; changes are limited per account.
 */
export function notificationSettingsRouter(
  notifications: NotificationsService,
  requireUser: RequestHandler,
  rateLimits: RateLimitStore,
): Router {
  const router = Router();
  router.use(SETTINGS, requireUser);
  const limit = accountRateLimit(rateLimits, { name: 'notification-settings', max: 60, windowSec: 60 * 60 });

  router.get(SETTINGS, async (req, res) => {
    res.json(await notifications.settings(viewerOf(req)));
  });

  router.put(SETTINGS, validate({ body: notificationSettingsPatch }), limit, async (req, res) => {
    res.json(await notifications.updateSettings(viewerOf(req), req.body as Partial<NotificationSettings>));
  });

  return router;
}
