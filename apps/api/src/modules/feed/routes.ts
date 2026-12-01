import { Router, type RequestHandler } from 'express';
import {
  createPostInput,
  FEED_LIMITS,
  feedQuery,
  newPostsQuery,
  voteInput,
  type CreatePostInput,
  type FeedQueryInput,
  type NewPostsQuery,
  type VoteInput,
} from '@circle/shared';
import { idOf, idParams } from '../../http/params';
import { accountRateLimit, type RateLimitStore } from '../../http/rateLimit';
import { validate } from '../../http/validate';
import { viewerOf } from '../auth';
import type { FeedService } from './service';

const HOUR_SEC = 60 * 60;

/**
 * Mounted at `/api/feed` (replies have their own router, threads'). Every route needs a signed-in
 * user; posting and upvoting are limited per account. Voting answers with the post, so it lives here.
 */
export function feedRouter(feed: FeedService, requireUser: RequestHandler, rateLimits: RateLimitStore): Router {
  const router = Router();
  router.use(requireUser);
  const postLimit = accountRateLimit(rateLimits, { name: 'feed-post', max: FEED_LIMITS.postsPerHour, windowSec: HOUR_SEC });
  // One budget for upvoting and taking upvotes back.
  const upvoteLimit = accountRateLimit(rateLimits, { name: 'feed-upvote', max: FEED_LIMITS.upvotesPerHour, windowSec: HOUR_SEC });

  router.get('/posts', validate({ query: feedQuery }), async (req, res) => {
    res.json(await feed.list(viewerOf(req), req.query as unknown as FeedQueryInput));
  });

  router.post('/posts', validate({ body: createPostInput }), postLimit, async (req, res) => {
    res.status(201).json(await feed.create(viewerOf(req), req.body as CreatePostInput));
  });

  // Before `/posts/:id`, which would take "new-count" as an id.
  router.get('/posts/new-count', validate({ query: newPostsQuery }), async (req, res) => {
    res.json(await feed.newCount(req.query as unknown as NewPostsQuery));
  });

  router.get('/posts/:id', validate({ params: idParams }), async (req, res) => {
    res.json(await feed.get(viewerOf(req), idOf(req)));
  });

  router.delete('/posts/:id', validate({ params: idParams }), async (req, res) => {
    await feed.remove(viewerOf(req), idOf(req));
    res.status(204).end();
  });

  router.post('/posts/:id/vote', validate({ params: idParams, body: voteInput }), async (req, res) => {
    res.json(await feed.vote(viewerOf(req), idOf(req), (req.body as VoteInput).optionId));
  });

  router.put('/posts/:id/upvote', validate({ params: idParams }), upvoteLimit, async (req, res) => {
    res.json(await feed.setUpvote(viewerOf(req), idOf(req), true));
  });

  router.delete('/posts/:id/upvote', validate({ params: idParams }), upvoteLimit, async (req, res) => {
    res.json(await feed.setUpvote(viewerOf(req), idOf(req), false));
  });

  router.put('/posts/:id/save', validate({ params: idParams }), async (req, res) => {
    res.json(await feed.setSaved(viewerOf(req), idOf(req), true));
  });

  router.delete('/posts/:id/save', validate({ params: idParams }), async (req, res) => {
    res.json(await feed.setSaved(viewerOf(req), idOf(req), false));
  });

  router.get('/saved', async (req, res) => {
    res.json(await feed.saved(viewerOf(req)));
  });

  router.get('/mine', async (req, res) => {
    res.json(await feed.mine(viewerOf(req)));
  });

  return router;
}
