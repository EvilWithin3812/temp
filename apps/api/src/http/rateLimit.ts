import type { RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { AppError } from './errors';

/** Fixed-window limit per client IP, counted in Redis so it holds across server instances. */
export function rateLimit(redis: Redis, opts: { name: string; max: number; windowSec: number }): RequestHandler {
  return async (req, res, next) => {
    const key = `rl:${opts.name}:${req.ip ?? 'unknown'}`;
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, opts.windowSec);
    if (count > opts.max) {
      res.setHeader('Retry-After', String(opts.windowSec));
      return next(new AppError('rate_limited', 'Too many attempts. Wait a minute and try again.'));
    }
    next();
  };
}
