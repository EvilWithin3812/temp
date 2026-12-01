import type { RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { clientIp } from './cloudFront';
import { AppError } from './errors';

/** Fixed-window limit per client IP, counted in Redis so it holds across server instances. */
export function rateLimit(redis: Redis, opts: { name: string; max: number; windowSec: number }): RequestHandler {
  return async (req, res, next) => {
    const key = `rl:${opts.name}:${clientIp(req, res)}`;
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

/**
 * Fixed-window limit per signed-in account, counted in Redis (docs/TECH.md → Community feed →
 * Limits). Reusable by any module: mount it AFTER `requireUser`, e.g.
 * `router.post('/posts', accountRateLimit(redis, { name: 'feed-post', max: 5, windowSec: 3600 }), …)`.
 * Keyed by account id (never logged, never sent). Over the limit: 429 `rate_limited`, with
 * Retry-After and "Slow down a bit, try again in N minutes." from the window's remaining time.
 */
export function accountRateLimit(redis: Redis, opts: { name: string; max: number; windowSec: number }): RequestHandler {
  return async (req, res, next) => {
    // Set by requireUser (read directly, so http/ never imports a module).
    if (!req.user) throw new AppError('unauthorized', 'Sign in to continue.');
    const key = `rl:${opts.name}:acct:${req.user.accountId}`;
    // Same transaction as `rateLimit`, plus the TTL left, for the message and Retry-After.
    const results = await redis.multi().incr(key).expire(key, opts.windowSec, 'NX').ttl(key).exec();
    const [err, count] = results?.[0] ?? [];
    if (err || typeof count !== 'number') throw err ?? new Error('Rate limit transaction failed.');
    if (count > opts.max) {
      const ttl = results?.[2]?.[1];
      const seconds = typeof ttl === 'number' && ttl > 0 ? ttl : opts.windowSec;
      const minutes = Math.ceil(seconds / 60);
      res.setHeader('Retry-After', String(seconds));
      return next(
        new AppError('rate_limited', `Slow down a bit, try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`),
      );
    }
    next();
  };
}
