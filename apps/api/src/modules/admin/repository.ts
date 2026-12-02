import type { Pool } from 'pg';

/**
 * The admin module's own storage: `identity.admin_visits` and the database's size. Nothing
 * about content, author links or author ids (a test greps this module for them).
 */
export interface AdminRepository {
  recordVisit(accountId: string, at: Date): Promise<void>;
  /** The latest visits, newest first. */
  recentVisits(limit: number): Promise<{ accountId: string; at: Date }[]>;
  /** `pg_database_size` of the current database, in bytes. */
  databaseBytes(): Promise<number>;
}

/** Connected as `circle_identity`. */
export function createPgAdminRepository(pool: Pool): AdminRepository {
  return {
    async recordVisit(accountId, at) {
      await pool.query('INSERT INTO identity.admin_visits (account_id, at) VALUES ($1, $2)', [accountId, at]);
    },
    async recentVisits(limit) {
      const { rows } = await pool.query<{ account_id: string; at: Date }>(
        'SELECT account_id, at FROM identity.admin_visits ORDER BY at DESC LIMIT $1',
        [limit],
      );
      return rows.map((r) => ({ accountId: r.account_id, at: r.at }));
    },
    async databaseBytes() {
      const { rows } = await pool.query<{ bytes: string }>('SELECT pg_database_size(current_database()) AS bytes');
      return Number(rows[0]?.bytes ?? 0);
    },
  };
}

/** In memory for unit tests. The "database" is reported as empty. */
export function createMemoryAdminRepository(): AdminRepository & { visits: { accountId: string; at: Date }[] } {
  const visits: { accountId: string; at: Date }[] = [];
  return {
    visits,
    async recordVisit(accountId, at) {
      visits.push({ accountId, at });
    },
    async recentVisits(limit) {
      return [...visits].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
    },
    async databaseBytes() {
      return 0;
    },
  };
}
