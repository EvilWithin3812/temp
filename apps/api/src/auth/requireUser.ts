import type { RequestHandler } from 'express';
import type { AccountRef, AccountsService } from '../modules/accounts';
import type { AuthMode } from '../config';
import { AppError } from '../http/errors';

/** The signed-in student, as every service sees them. */
export type Viewer = AccountRef;

declare module 'express-serve-static-core' {
  interface Request {
    user?: Viewer;
  }
}

export const DEV_USER_HEADER = 'x-dev-user';

/**
 * Sets `req.user` or answers 401.
 * - `dev`: trusts `X-Dev-User: <enrollment>` naming a seeded account (never in production; see config).
 * - `off`: always 401 until Microsoft sign-in exists.
 */
export function requireUser(accounts: AccountsService, authMode: AuthMode): RequestHandler {
  return async (req, _res, next) => {
    if (authMode !== 'dev') return next(new AppError('unauthorized', 'Sign in required'));
    const enrollment = req.get(DEV_USER_HEADER)?.trim().toUpperCase();
    if (!enrollment) return next(new AppError('unauthorized', 'Sign in required'));
    const account = await accounts.findByEnrollment(enrollment);
    if (!account) return next(new AppError('unauthorized', 'Unknown test student'));
    req.user = account;
    next();
  };
}

/** The viewer set by `requireUser`. Throws 401 if the route forgot the middleware. */
export function viewerOf(req: { user?: Viewer }): Viewer {
  if (!req.user) throw new AppError('unauthorized', 'Sign in required');
  return req.user;
}
