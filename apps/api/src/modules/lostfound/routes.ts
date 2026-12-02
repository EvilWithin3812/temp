import { Router, type RequestHandler } from 'express';
import {
  contactLostItemInput,
  createLostItemInput,
  type ContactLostItemInput,
  type CreateLostItemInput,
} from '@circle/shared';
import { idOf, idParams } from '../../http/params';
import { validate } from '../../http/validate';
import { viewerOf } from '../auth';
import type { LostFoundService } from './service';

/**
 * Mounted at `/api/lost`. Every route needs a signed-in user. Photos are uploaded through
 * `/api/media` (purpose `lost`) and passed as `photoIds` when posting; they're served at `/media/<id>.jpg`.
 */
export function lostFoundRouter(lost: LostFoundService, requireUser: RequestHandler): Router {
  const router = Router();
  router.use(requireUser);

  router.get('/items', async (req, res) => {
    res.json(await lost.list(viewerOf(req)));
  });

  router.post('/items', validate({ body: createLostItemInput }), async (req, res) => {
    res.status(201).json(await lost.create(viewerOf(req), req.body as CreateLostItemInput));
  });

  router.get('/items/:id', validate({ params: idParams }), async (req, res) => {
    res.json(await lost.get(viewerOf(req), idOf(req)));
  });

  router.post('/items/:id/resolve', validate({ params: idParams }), async (req, res) => {
    res.json(await lost.resolve(viewerOf(req), idOf(req)));
  });

  // "This is mine" / "I found it": opens (get-or-create) my DM with the poster.
  router.post('/items/:id/conversation', validate({ params: idParams, body: contactLostItemInput }), async (req, res) => {
    res.json(await lost.contact(viewerOf(req), idOf(req), (req.body as ContactLostItemInput).answer));
  });

  return router;
}
