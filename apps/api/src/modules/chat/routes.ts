import { Router, type RequestHandler } from 'express';
import { sendDmInput, type SendDmInput } from '@circle/shared';
import { viewerOf } from '../../auth/requireUser';
import { idOf, idParams } from '../../http/params';
import { validate } from '../../http/validate';
import type { ChatService } from './service';

/**
 * Mounted at `/api`. Owns `/messages/*` plus the "Message seller" entry point
 * `POST /market/listings/:id/conversation` (the market router doesn't know about chat, so
 * chat → market stays the only dependency direction).
 */
export function chatRouter(chat: ChatService, requireUser: RequestHandler): Router {
  const router = Router();

  router.post('/market/listings/:id/conversation', requireUser, validate(idParams, 'params'), async (req, res) => {
    res.json(await chat.openForListing(viewerOf(req), idOf(req)));
  });

  router.get('/messages', requireUser, async (req, res) => {
    res.json(await chat.list(viewerOf(req)));
  });

  router.get('/messages/:id', requireUser, validate(idParams, 'params'), async (req, res) => {
    res.json(await chat.get(viewerOf(req), idOf(req)));
  });

  router.get('/messages/:id/messages', requireUser, validate(idParams, 'params'), async (req, res) => {
    res.json(await chat.messages(viewerOf(req), idOf(req)));
  });

  router.post('/messages/:id/messages', requireUser, validate(idParams, 'params'), validate(sendDmInput), async (req, res) => {
    const { text } = req.body as SendDmInput;
    res.status(201).json(await chat.send(viewerOf(req), idOf(req), text));
  });

  return router;
}
