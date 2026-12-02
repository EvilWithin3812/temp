import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';
import { clientIp } from './cloudFront';
import { AppError } from './errors';

/**
 * Fixed-window counters, shared by every server instance. The first hit starts a window of
 * `windowSec`; later hits in it count up and never stretch it; the first hit after it ends starts a
 * new one. Implemented on Postgres (`identity.rate_limits`, role circle_identity) and in memory.
 */
export interface RateLimitStore {
  /** Counts one hit. `hits` includes this one; `resetsInSec` is what is left of the window. */
  hit(key: string, windowSec: number): Promise<{ hits: number; resetsInSec: number }>;
}

type Limit = { name: string; max: number; windowSec: number };

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** The stored key for an IP limit. Holds a hash of the IP, never the IP. */
export const ipLimitKey = (name: string, ip: string) => `rl:${name}:ip:${sha256(ip)}`;

/** The stored key for an account limit. Holds a hash of the account id, never the id. */
export const accountLimitKey = (name: string, accountId: string) => `rl:${name}:acct:${sha256(accountId)}`;

/** Fixed-window limit per client IP. */
export function rateLimit(store: RateLimitStore, opts: Limit): RequestHandler {
  return async (req, res, next) => {
    const { hits } = await store.hit(ipLimitKey(opts.name, clientIp(req, res)), opts.windowSec);
    if (hits > opts.max) {
      res.setHeader('Retry-After', String(opts.windowSec));
      return next(new AppError('rate_limited', 'Too many attempts. Wait a minute and try again.'));
    }
    next();
  };
}

/**
 * Fixed-window limit per signed-in account (docs/TECH.md → Community feed → Limits). Reusable by
 * any module: mount it AFTER `requireUser`, e.g.
 * `router.post('/posts', accountRateLimit(rateLimits, { name: 'feed-post', max: 5, windowSec: 3600 }), …)`.
 * Keyed by a hash of the account id (never logged, never sent). Over the limit: 429 `rate_limited`,
 * with Retry-After and "Slow down a bit, try again in N minutes." from the window's remaining time.
 */
export function accountRateLimit(store: RateLimitStore, opts: Limit): RequestHandler {
  return async (req, res, next) => {
    // Set by requireUser (read directly, so http/ never imports a module).
    if (!req.user) throw new AppError('unauthorized', 'Sign in to continue.');
    const { hits, resetsInSec } = await store.hit(accountLimitKey(opts.name, req.user.accountId), opts.windowSec);
    if (hits > opts.max) {
      const seconds = resetsInSec > 0 ? resetsInSec : opts.windowSec;
      const minutes = Math.ceil(seconds / 60);
      res.setHeader('Retry-After', String(seconds));
      return next(
        new AppError('rate_limited', `Slow down a bit, try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`),
      );
    }
    next();
  };
}
