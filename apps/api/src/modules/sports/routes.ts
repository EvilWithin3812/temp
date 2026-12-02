import { Router, type RequestHandler } from 'express';
import { createMatchInput, sendMatchChatInput, type CreateMatchInput, type SendMatchChatInput } from '@circle/shared';
import { idOf, idParams } from '../../http/params';
import { validate } from '../../http/validate';
import { viewerOf } from '../auth';
import type { SportsService } from './service';

/**
 * Mounted at `/api/sports`. Every route needs a signed-in user (students, staff and faculty
 * alike: Sports never shows an enrollment number). POSTs pass the app-wide Origin check.
 */
export function sportsRouter(sports: SportsService, requireUser: RequestHandler): Router {
  const router = Router();
  router.use(requireUser);

  router.get('/matches', async (req, res) => {
    res.json(await sports.list(viewerOf(req)));
  });

  router.post('/matches', validate({ body: createMatchInput }), async (req, res) => {
    res.status(201).json(await sports.create(viewerOf(req), req.body as CreateMatchInput));
  });

  router.get('/matches/:id', validate({ params: idParams }), async (req, res) => {
    res.json(await sports.get(viewerOf(req), idOf(req)));
  });

  // "I'm in": join request + DM with the organizer.
  router.post('/matches/:id/requests', validate({ params: idParams }), async (req, res) => {
    res.json(await sports.requestToJoin(viewerOf(req), idOf(req)));
  });

  // "Message organizer": DM without a request.
  router.post('/matches/:id/conversation', validate({ params: idParams }), async (req, res) => {
    res.json(await sports.messageOrganizer(viewerOf(req), idOf(req)));
  });

  // "Leave game": an accepted player gives the spot back before the start; the organizer hands the
  // game to the player accepted first (or cancels it when nobody else is in it).
  router.post('/matches/:id/leave', validate({ params: idParams }), async (req, res) => {
    await sports.leave(viewerOf(req), idOf(req));
    res.status(204).end();
  });

  // The game's group chat: members only (404 for anyone else).
  router.get('/matches/:id/chat', validate({ params: idParams }), async (req, res) => {
    res.json(await sports.chat(viewerOf(req), idOf(req)));
  });

  router.get('/matches/:id/chat/messages', validate({ params: idParams }), async (req, res) => {
    res.json(await sports.chatMessages(viewerOf(req), idOf(req)));
  });

  router.post('/matches/:id/chat/messages', validate({ params: idParams, body: sendMatchChatInput }), async (req, res) => {
    const { text } = req.body as SendMatchChatInput;
    res.status(201).json(await sports.sendChat(viewerOf(req), idOf(req), text));
  });

  router.post('/requests/:id/accept', validate({ params: idParams }), async (req, res) => {
    await sports.decide(viewerOf(req), idOf(req), 'accept');
    res.status(204).end();
  });

  router.post('/requests/:id/decline', validate({ params: idParams }), async (req, res) => {
    await sports.decide(viewerOf(req), idOf(req), 'decline');
    res.status(204).end();
  });

  // The organizer removes an accepted player (frees the spot; they can't ask again).
  router.post('/requests/:id/remove', validate({ params: idParams }), async (req, res) => {
    await sports.remove(viewerOf(req), idOf(req));
    res.status(204).end();
  });

  router.post('/requests/:id/withdraw', validate({ params: idParams }), async (req, res) => {
    await sports.withdraw(viewerOf(req), idOf(req));
    res.status(204).end();
  });

  router.get('/mine', async (req, res) => {
    res.json(await sports.mine(viewerOf(req)));
  });

  // The group chats I'm in (organizer or accepted player), latest activity first.
  router.get('/chats', async (req, res) => {
    res.json(await sports.chats(viewerOf(req)));
  });

  return router;
}
