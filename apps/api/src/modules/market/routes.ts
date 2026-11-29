import { Router, type RequestHandler } from 'express';
import { createListingInput, type CreateListingInput } from '@circle/shared';
import { viewerOf } from '../../auth/requireUser';
import { idOf, idParams } from '../../http/params';
import { validate } from '../../http/validate';
import type { MarketService } from './service';

/** Mounted at `/api/market`. Every route needs a signed-in student. */
export function marketRouter(market: MarketService, requireUser: RequestHandler): Router {
  const router = Router();
  router.use(requireUser);

  router.get('/listings', async (req, res) => {
    res.json(await market.list(viewerOf(req)));
  });

  router.post('/listings', validate(createListingInput), async (req, res) => {
    res.status(201).json(await market.create(viewerOf(req), req.body as CreateListingInput));
  });

  router.post('/listings/:id/sold', validate(idParams, 'params'), async (req, res) => {
    res.json(await market.markSold(viewerOf(req), idOf(req)));
  });

  // "Message seller": opens (get-or-create) my DM about the listing.
  router.post('/listings/:id/conversation', validate(idParams, 'params'), async (req, res) => {
    res.json(await market.openConversation(viewerOf(req), idOf(req)));
  });

  return router;
}
