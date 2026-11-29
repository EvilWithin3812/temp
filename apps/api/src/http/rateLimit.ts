import type { RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { AppError } from './errors';

/** Fixed-window limit per client IP, counted in Redis so it holds across server instances. */
export function rateLimit(redis: Redis, opts: { name: string; max: number; windowSec: number }): RequestHandler {
  return async (req, res, next) => {
    const key = `rl:${opts.name}:${req.ip ?? 'unknown'}`;
    // One transaction, so a key never lives without a TTL. NX sets it only when there is none,
    // which also heals a key left without one, and never stretches a running window.
    const results = await redis.multi().incr(key).expire(key, opts.windowSec, 'NX').exec();
    const [err, count] = results?.[0] ?? [];
    if (err || typeof count !== 'number') throw err ?? new Error('Rate limit transaction failed.');
    if (count > opts.max) {
      res.setHeader('Retry-After', String(opts.windowSec));
      return next(new AppError('rate_limited', 'Too many attempts. Wait a minute and try again.'));
    }
    next();
  };
}
