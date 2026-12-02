import pg from 'pg';
import { migrate } from '../src/db/migrate';
import { testEnv } from './env';

/**
 * Rebuilds the test database from the migrations on every run, so tests always see the current
 * schema (nothing is deployed yet; migrations may still be rewritten). Test database only.
 */
export default async function setup(): Promise<void> {
  const client = new pg.Client({ connectionString: testEnv.databaseUrl });
  await client.connect();
  try {
    await client.query('DROP SCHEMA IF EXISTS identity, content, stats CASCADE');
    await client.query('DROP TABLE IF EXISTS public.schema_migrations');
  } finally {
    await client.end();
  }
  await migrate(testEnv.databaseUrl);
}
