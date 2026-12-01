import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { createReplyInput, FEED_LIMITS, replySort, type CreateReplyInput, type ReplySort } from '@circle/shared';
import { idOf, idParams } from '../../http/params';
import { accountRateLimit, type RateLimitStore } from '../../http/rateLimit';
import { validate } from '../../http/validate';
import { viewerOf } from '../auth';
import type { ThreadsService } from './service';

const HOUR_SEC = 60 * 60;
const REPLIES = '/posts/:id/replies';

const repliesQuery = z.object({ sort: replySort.default('top') });
const replyParams = idParams.extend({ replyId: z.uuid({ message: 'Not a valid id' }) });

/**
 * Mounted at `/api/feed`, beside the feed router, for `/posts/:id/replies…` only. Signed in;
 * replying and upvoting are limited per account (upvotes share the feed's 'feed-upvote' budget).
 */
export function threadsRouter(threads: ThreadsService, requireUser: RequestHandler, rateLimits: RateLimitStore): Router {
  const router = Router();
  router.use(REPLIES, requireUser);
  const replyLimit = accountRateLimit(rateLimits, { name: 'feed-reply', max: FEED_LIMITS.repliesPerHour, windowSec: HOUR_SEC });
  // The same name as the post upvote limit: one budget for post and reply upvotes.
  const upvoteLimit = accountRateLimit(rateLimits, { name: 'feed-upvote', max: FEED_LIMITS.upvotesPerHour, windowSec: HOUR_SEC });
  const replyIdOf = (req: { params: unknown }) => (req.params as z.infer<typeof replyParams>).replyId;

  router.get(REPLIES, validate({ params: idParams, query: repliesQuery }), async (req, res) => {
    res.json(await threads.list(viewerOf(req), idOf(req), (req.query as unknown as { sort: ReplySort }).sort));
  });

  router.post(REPLIES, validate({ params: idParams, body: createReplyInput }), replyLimit, async (req, res) => {
    res.status(201).json(await threads.create(viewerOf(req), idOf(req), req.body as CreateReplyInput));
  });

  router.delete(`${REPLIES}/:replyId`, validate({ params: replyParams }), async (req, res) => {
    await threads.remove(viewerOf(req), idOf(req), replyIdOf(req));
    res.status(204).end();
  });

  router.put(`${REPLIES}/:replyId/upvote`, validate({ params: replyParams }), upvoteLimit, async (req, res) => {
    res.json(await threads.setUpvote(viewerOf(req), idOf(req), replyIdOf(req), true));
  });

  router.delete(`${REPLIES}/:replyId/upvote`, validate({ params: replyParams }), upvoteLimit, async (req, res) => {
    res.json(await threads.setUpvote(viewerOf(req), idOf(req), replyIdOf(req), false));
  });

  return router;
}
