import pg from 'pg';

/** A pool for one database role. The app gets the `circle_identity` pool; content gets its own later. */
export function createPool(connectionString: string): pg.Pool {
  return new pg.Pool({ connectionString, max: 10 });
}
