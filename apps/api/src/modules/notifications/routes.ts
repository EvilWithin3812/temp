import { Router, type RequestHandler } from 'express';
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
