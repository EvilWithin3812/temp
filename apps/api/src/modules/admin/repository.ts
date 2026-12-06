import type { Pool } from 'pg';

/**
 * The admin module's own storage: `identity.admin_visits` and the database's size. Nothing
 * about content, author links or author ids (a test greps this module for them).
 */
export interface AdminRepository {
  /**
   * Records a visit at `at`, unless this admin already has one less than `gapMs` before it. Safe
   * across API instances and concurrent requests (the check and the insert are one step).
   */
  recordVisit(accountId: string, at: Date, gapMs: number): Promise<void>;
  /** The latest visits, newest first. */
  recentVisits(limit: number): Promise<{ accountId: string; at: Date }[]>;
  /** `pg_database_size` of the current database, in bytes. */
  databaseBytes(): Promise<number>;
}

/** Connected as `circle_identity`. */
export function createPgAdminRepository(pool: Pool): AdminRepository {
  return {
    async recordVisit(accountId, at, gapMs) {
      // A per-admin advisory lock makes check-then-insert atomic: two requests landing on two Lambda
      // instances at once record one visit, not two.
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query("SELECT pg_advisory_xact_lock(hashtext('admin_visit:' || $1))", [accountId]);
        await client.query(
          `INSERT INTO identity.admin_visits (account_id, at)
           SELECT $1, $2::timestamptz
           WHERE NOT EXISTS (
             SELECT 1 FROM identity.admin_visits
             WHERE account_id = $1 AND at > $2::timestamptz - make_interval(secs => $3::double precision / 1000)
           )`,
          [accountId, at, gapMs],
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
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
    async recordVisit(accountId, at, gapMs) {
      const recent = visits.some((v) => v.accountId === accountId && at.getTime() - v.at.getTime() < gapMs);
      if (!recent) visits.push({ accountId, at });
    },
    async recentVisits(limit) {
      return [...visits].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
    },
    async databaseBytes() {
      return 0;
    },
  };
}
