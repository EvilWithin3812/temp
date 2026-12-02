import { Router, type RequestHandler } from 'express';
import { createRideInput, sendRideChatInput, type CreateRideInput, type SendRideChatInput } from '@circle/shared';
import { idOf, idParams } from '../../http/params';
import { validate } from '../../http/validate';
import { viewerOf } from '../auth';
import type { RidesService } from './service';

/**
 * Mounted at `/api/rides`. Every route needs a signed-in user (students, staff and faculty
 * alike: Rides never shows an enrollment number). POSTs pass the app-wide Origin check.
 */
export function ridesRouter(rides: RidesService, requireUser: RequestHandler): Router {
  const router = Router();
  router.use(requireUser);

  router.get('/', async (req, res) => {
    res.json(await rides.list(viewerOf(req)));
  });

  router.post('/', validate({ body: createRideInput }), async (req, res) => {
    res.status(201).json(await rides.create(viewerOf(req), req.body as CreateRideInput));
  });

  // Before `/:id`, so "mine" and "chats" aren't taken for an id.
  router.get('/mine', async (req, res) => {
    res.json(await rides.mine(viewerOf(req)));
  });

  // The group chats I'm in (host or accepted rider), latest activity first.
  router.get('/chats', async (req, res) => {
    res.json(await rides.chats(viewerOf(req)));
  });

  router.get('/:id', validate({ params: idParams }), async (req, res) => {
    res.json(await rides.get(viewerOf(req), idOf(req)));
  });

  // "Ask for a seat": seat request + DM with the owner.
  router.post('/:id/requests', validate({ params: idParams }), async (req, res) => {
    res.json(await rides.requestSeat(viewerOf(req), idOf(req)));
  });

  // "Leave this ride": an accepted rider gives the seat back before departure; the host hands the
  // ride to the rider accepted first (or cancels it when nobody else is in it).
  router.post('/:id/leave', validate({ params: idParams }), async (req, res) => {
    await rides.leave(viewerOf(req), idOf(req));
    res.status(204).end();
  });

  // The ride's group chat: members only (404 for anyone else).
  router.get('/:id/chat', validate({ params: idParams }), async (req, res) => {
    res.json(await rides.chat(viewerOf(req), idOf(req)));
  });

  router.get('/:id/chat/messages', validate({ params: idParams }), async (req, res) => {
    res.json(await rides.chatMessages(viewerOf(req), idOf(req)));
  });

  router.post('/:id/chat/messages', validate({ params: idParams, body: sendRideChatInput }), async (req, res) => {
    const { text } = req.body as SendRideChatInput;
    res.status(201).json(await rides.sendChat(viewerOf(req), idOf(req), text));
  });

  router.post('/requests/:id/accept', validate({ params: idParams }), async (req, res) => {
    await rides.decide(viewerOf(req), idOf(req), 'accept');
    res.status(204).end();
  });

  router.post('/requests/:id/decline', validate({ params: idParams }), async (req, res) => {
    await rides.decide(viewerOf(req), idOf(req), 'decline');
    res.status(204).end();
  });

  // The host removes an accepted rider (frees the seat; they can't ask again).
  router.post('/requests/:id/remove', validate({ params: idParams }), async (req, res) => {
    await rides.remove(viewerOf(req), idOf(req));
    res.status(204).end();
  });

  router.post('/requests/:id/withdraw', validate({ params: idParams }), async (req, res) => {
    await rides.withdraw(viewerOf(req), idOf(req));
    res.status(204).end();
  });

  return router;
}
