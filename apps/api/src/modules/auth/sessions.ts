import { createHash, randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';

/**
 * Server-side sessions. The browser holds a random token; Redis holds only its SHA-256 hash.
 * Fixed 30-day lifetime (not sliding): after that, sign in with Microsoft again.
 */
export const SESSION_TTL_SEC = 30 * 24 * 60 * 60;

export type SessionStore = ReturnType<typeof createSessionStore>;

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createSessionStore(redis: Redis) {
  const sessKey = (hash: string) => `sess:${hash}`;
  const acctKey = (accountId: string) => `acct_sess:${accountId}`;

  async function destroyAll(accountId: string): Promise<void> {
    const hashes = await redis.smembers(acctKey(accountId));
    await redis.del(acctKey(accountId), ...hashes.map(sessKey));
  }

  return {
    /** Returns the token for the cookie. It is never stored. */
    async create(accountId: string): Promise<string> {
      const token = randomBytes(32).toString('base64url');
      const hash = hashToken(token);
      await redis
        .multi()
        .set(sessKey(hash), accountId, 'EX', SESSION_TTL_SEC)
        .sadd(acctKey(accountId), hash)
        .expire(acctKey(accountId), SESSION_TTL_SEC)
        .exec();
      return token;
    },

    /** The account id for this token, or null if it is unknown or expired. */
    async resolve(token: string): Promise<string | null> {
      return redis.get(sessKey(hashToken(token)));
    },

    async destroy(token: string): Promise<void> {
      const hash = hashToken(token);
      const accountId = await redis.getdel(sessKey(hash));
      if (accountId) await redis.srem(acctKey(accountId), hash);
    },

    destroyAll,
  };
}
