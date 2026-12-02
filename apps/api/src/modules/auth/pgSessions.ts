import type { Pool } from 'pg';
import type { Clock } from '../../clock';
import { sweepExpired } from '../../db/sweepExpired';
import { hashToken, newSessionToken, sessionExpiry, type SessionStore } from './sessions';

/** Sessions in `identity.sessions`, through the identity pool only. */
export function createPgSessionStore(identity: Pool, now: Clock): SessionStore {
  return {
    async create(accountId) {
      const token = newSessionToken();
      const at = now();
      // Every sign-in also clears out expired rows, so no separate cleanup job is needed.
      await sweepExpired(identity, at);
      await identity.query(
        'INSERT INTO identity.sessions (token_hash, account_id, created_at, expires_at) VALUES ($1, $2, $3, $4)',
        [hashToken(token), accountId, at, sessionExpiry(at)],
      );
      return token;
    },

    async resolve(token) {
      const { rows } = await identity.query<{ account_id: string }>(
        'SELECT account_id FROM identity.sessions WHERE token_hash = $1 AND expires_at > $2',
        [hashToken(token), now()],
      );
      return rows[0]?.account_id ?? null;
    },

    async destroy(token) {
      await identity.query('DELETE FROM identity.sessions WHERE token_hash = $1', [hashToken(token)]);
    },

    // One statement: every session row carries its account id, so none can be missed.
    async destroyAll(accountId) {
      await identity.query('DELETE FROM identity.sessions WHERE account_id = $1', [accountId]);
    },
  };
}
