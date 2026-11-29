import type { Request } from 'express';

/**
 * Where the auth router is mounted, and the HTTP names auth reads. The Microsoft redirect URI is
 * `${PUBLIC_ORIGIN}${CALLBACK_PATH}`; it must be registered in the Microsoft app registration.
 */
export const AUTH_BASE_PATH = '/api/auth';
export const CALLBACK_PATH = `${AUTH_BASE_PATH}/microsoft/callback`;
export const FLOW_COOKIE_PATH = `${AUTH_BASE_PATH}/microsoft`;

export const SESSION_COOKIE = 'circle_session';
export const FLOW_COOKIE = 'circle_oauth';
/** AUTH_MODE=dev only: names a seeded account by enrollment number. */
export const DEV_USER_HEADER = 'x-dev-user';

/** A cookie's value only if it's a non-empty string. cookie-parser turns `j:{...}` values into objects. */
export function readCookie(req: Request, name: string): string | undefined {
  const value: unknown = req.cookies?.[name];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

export function sessionTokenOf(req: Request): string | undefined {
  return readCookie(req, SESSION_COOKIE);
}

/** The `X-Dev-User` enrollment, normalised; undefined when absent. Only honoured in dev mode. */
export function devUserOf(req: Request): string | undefined {
  const value = req.get(DEV_USER_HEADER)?.trim().toUpperCase();
  return value ? value : undefined;
}
