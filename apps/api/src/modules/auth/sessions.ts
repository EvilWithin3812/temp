import { createHash, randomBytes } from 'node:crypto';

/**
 * Server-side sessions. The browser holds a random token; the store holds only its SHA-256 hash.
 * Fixed 30-day lifetime (not sliding): after that, sign in with Microsoft again.
 * Implemented on Postgres (`identity.sessions`, role circle_identity) and in memory (unit tests).
 */
export const SESSION_TTL_SEC = 30 * 24 * 60 * 60;

export interface SessionStore {
  /** Returns the token for the cookie. It is never stored. */
  create(accountId: string): Promise<string>;
  /** The account id for this token, or null if it is unknown or expired. Never extends the session. */
  resolve(token: string): Promise<string | null>;
  destroy(token: string): Promise<void>;
  /** Ends every session of the account in one step. */
  destroyAll(accountId: string): Promise<void>;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** A new random session token (32 bytes, base64url). */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** When a session created at `now` ends. */
export function sessionExpiry(now: Date): Date {
  return new Date(now.getTime() + SESSION_TTL_SEC * 1000);
}
