import type { RequestHandler } from 'express';
import { AppError } from '../../http/errors';
import type { AccountRef } from '../accounts';
import { devUserOf, sessionTokenOf } from './http';
import type { AuthService } from './service';

/** The signed-in person, as every service sees them. Content uses `authorId` only. */
export type Viewer = AccountRef;

declare module 'express-serve-static-core' {
  interface Request {
    user?: Viewer;
  }
}

/**
 * Sets `req.user` or answers 401: the session cookie (an active account) first; only with no
 * live session and AUTH_MODE=dev, the `X-Dev-User` header (see `AuthService.resolveViewer`).
 */
export function requireUser(auth: AuthService): RequestHandler {
  return async (req, _res, next) => {
    req.user = await auth.resolveViewer(sessionTokenOf(req), devUserOf(req));
    next();
  };
}

/** The viewer set by `requireUser`. Throws 401 if the route forgot the middleware. */
export function viewerOf(req: { user?: Viewer }): Viewer {
  if (!req.user) throw new AppError('unauthorized', 'Sign in to continue.');
  return req.user;
}
