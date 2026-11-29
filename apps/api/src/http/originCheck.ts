import type { RequestHandler } from 'express';
import { AppError } from './errors';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF guard: any request that changes something must come from the web app. Works with the
 * SameSite=Lax session cookie, so another site can't make a signed-in browser act for it.
 */
export function originCheck(webOrigin: string): RequestHandler {
  return (req, _res, next) => {
    if (SAFE.has(req.method)) return next();
    if (req.get('origin') !== webOrigin) return next(new AppError('forbidden', 'Request not allowed from this origin.'));
    next();
  };
}
