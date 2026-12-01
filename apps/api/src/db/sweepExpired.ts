import type { Pool } from 'pg';

/**
 * Deletes expired sessions, sign-in flows and rate-limit windows (migration 010), so nothing piles
 * up. Readers already ignore expired rows; this only reclaims space. One statement, each DELETE on
 * an indexed expiry column. Runs on the identity pool, from every new session.
 */
export async function sweepExpired(identity: Pool, now: Date): Promise<void> {
  await identity.query(
    `WITH s AS (DELETE FROM identity.sessions WHERE expires_at <= $1),
          f AS (DELETE FROM identity.sign_in_flows WHERE expires_at <= $1)
     DELETE FROM identity.rate_limits WHERE window_ends <= $1`,
    [now],
  );
}
