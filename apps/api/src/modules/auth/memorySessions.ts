import type { Clock } from '../../clock';
import { hashToken, newSessionToken, sessionExpiry, type SessionStore } from './sessions';

/** In-memory sessions for unit tests. Same contract as the Postgres one. */
export function createMemorySessionStore(now: Clock): SessionStore {
  const rows = new Map<string, { accountId: string; expiresAt: number }>(); // by token hash

  return {
    async create(accountId) {
      const token = newSessionToken();
      rows.set(hashToken(token), { accountId, expiresAt: sessionExpiry(now()).getTime() });
      return token;
    },
    async resolve(token) {
      const row = rows.get(hashToken(token));
      return row && row.expiresAt > now().getTime() ? row.accountId : null;
    },
    async destroy(token) {
      rows.delete(hashToken(token));
    },
    async destroyAll(accountId) {
      for (const [hash, row] of rows) if (row.accountId === accountId) rows.delete(hash);
    },
  };
}
