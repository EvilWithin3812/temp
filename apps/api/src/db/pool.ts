import pg from 'pg';

/** A Postgres pool for DATABASE_URL. Throws with a setup hint when it is missing. */
export function createPool(databaseUrl: string | undefined): pg.Pool {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not set. Copy apps/api/.env.example to apps/api/.env and set it.');
  }
  return new pg.Pool({ connectionString: databaseUrl, max: 10 });
}
