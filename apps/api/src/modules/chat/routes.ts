import { Router, type RequestHandler } from 'express';
import { sendDmInput, type SendDmInput } from '@circle/shared';
import { viewerOf } from '../auth';
import { idOf, idParams } from '../../http/params';
import { validate } from '../../http/validate';
import type { ChatService } from './service';

/**
 * Mounted at `/api`. Owns `/messages/*`. DMs are opened by the subject's own module
 * (`POST /market/listings/:id/conversation`, `POST /sports/matches/:id/requests|conversation`,
 * `POST /rides/:id/requests`)
 * through chat's `DmDirectory`.
 */
export function chatRouter(chat: ChatService, requireUser: RequestHandler): Router {
  const router = Router();

  router.get('/messages', requireUser, async (req, res) => {
    res.json(await chat.list(viewerOf(req)));
  });

  router.get('/messages/:id', requireUser, validate({ params: idParams }), async (req, res) => {
    res.json(await chat.get(viewerOf(req), idOf(req)));
  });

  router.get('/messages/:id/messages', requireUser, validate({ params: idParams }), async (req, res) => {
    res.json(await chat.messages(viewerOf(req), idOf(req)));
  });

  // Delete a chat for me (the other person keeps it), and Undo.
  router.delete('/messages/:id', requireUser, validate({ params: idParams }), async (req, res) => {
    await chat.hide(viewerOf(req), idOf(req));
    res.status(204).end();
  });

  router.post('/messages/:id/restore', requireUser, validate({ params: idParams }), async (req, res) => {
    await chat.restore(viewerOf(req), idOf(req));
    res.status(204).end();
  });

  router.post('/messages/:id/messages', requireUser, validate({ params: idParams, body: sendDmInput }), async (req, res) => {
    const { text } = req.body as SendDmInput;
    res.status(201).json(await chat.send(viewerOf(req), idOf(req), text));
  });

  return router;
}
