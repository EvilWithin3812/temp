import express, { Router, type RequestHandler } from 'express';
import {
  contactLostItemInput,
  createLostItemInput,
  LOST_PHOTO_MAX_BYTES,
  type ContactLostItemInput,
  type CreateLostItemInput,
} from '@circle/shared';
import { AppError } from '../../http/errors';
import { idOf, idParams } from '../../http/params';
import { validate } from '../../http/validate';
import { viewerOf } from '../auth';
import type { LostFoundService } from './service';

/** Raw JPEG bodies for the photo upload only (the app-wide JSON limit stays 10 kB). */
const jpegBody = express.raw({ type: 'image/jpeg', limit: LOST_PHOTO_MAX_BYTES });

/** Mounted at `/api/lost`. Every route needs a signed-in user. */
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

  router.put('/items/:id/photo', validate({ params: idParams }), jpegBody, async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw new AppError('invalid', 'Send the photo as image/jpeg.');
    }
    await lost.putPhoto(viewerOf(req), idOf(req), req.body);
    res.status(204).end();
  });

  router.get('/items/:id/photo', validate({ params: idParams }), async (req, res) => {
    const jpeg = await lost.getPhoto(viewerOf(req), idOf(req));
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' }).send(jpeg);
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
