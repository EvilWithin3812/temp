import pg from 'pg';

/** A pool for one database role: `circle_identity` (accounts), `circle_content` (content) or the owner (migrations, seed). */
export function createPool(connectionString: string, max = 10): pg.Pool {
  return new pg.Pool({ connectionString, max });
}
