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

const SESS_PREFIX = 'sess:';

/**
 * Reads the account's session set, deletes every session in it and the set, in one step, so a
 * sign-in landing in between can't leave a live session that sign-out-all no longer knows about.
 * KEYS[1] = acct_sess:<id>, ARGV[1] = session key prefix.
 */
const DESTROY_ALL = `
local hashes = redis.call('SMEMBERS', KEYS[1])
for _, hash in ipairs(hashes) do
  redis.call('DEL', ARGV[1] .. hash)
end
redis.call('DEL', KEYS[1])
return #hashes
`;

export function createSessionStore(redis: Redis) {
  const sessKey = (hash: string) => `${SESS_PREFIX}${hash}`;
  const acctKey = (accountId: string) => `acct_sess:${accountId}`;

  async function destroyAll(accountId: string): Promise<void> {
    await redis.eval(DESTROY_ALL, 1, acctKey(accountId), SESS_PREFIX);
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
