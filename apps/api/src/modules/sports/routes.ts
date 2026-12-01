import { Router, type RequestHandler } from 'express';
import { createMatchInput, type CreateMatchInput } from '@circle/shared';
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

  // "I'm in": join request + DM with the organizer.
  router.post('/matches/:id/requests', validate({ params: idParams }), async (req, res) => {
    res.json(await sports.requestToJoin(viewerOf(req), idOf(req)));
  });

  // "Message organizer": DM without a request.
  router.post('/matches/:id/conversation', validate({ params: idParams }), async (req, res) => {
    res.json(await sports.messageOrganizer(viewerOf(req), idOf(req)));
  });

  router.post('/requests/:id/accept', validate({ params: idParams }), async (req, res) => {
    await sports.decide(viewerOf(req), idOf(req), 'accept');
    res.status(204).end();
  });

  router.post('/requests/:id/decline', validate({ params: idParams }), async (req, res) => {
    await sports.decide(viewerOf(req), idOf(req), 'decline');
    res.status(204).end();
  });

  router.post('/requests/:id/withdraw', validate({ params: idParams }), async (req, res) => {
    await sports.withdraw(viewerOf(req), idOf(req));
    res.status(204).end();
  });

  router.get('/mine', async (req, res) => {
    res.json(await sports.mine(viewerOf(req)));
  });

  return router;
}
