import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';

/**
 * Applies `migrations/NNN_*.sql` in order, each in its own transaction, recording applied files
 * in `public.schema_migrations`. Runs as the database owner (DATABASE_URL), never as an app role.
 */

const DEFAULT_DIR = fileURLToPath(new URL('../../migrations/', import.meta.url));
const FILE = /^\d{3}_[a-z0-9_]+\.sql$/;
const LOCK_ID = 7_331_001; // advisory lock so two runners never apply at once

export async function migrate(databaseUrl: string, dir = DEFAULT_DIR): Promise<string[]> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query(
      `CREATE TABLE IF NOT EXISTS public.schema_migrations (
         name text PRIMARY KEY,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
    );
    const { rows } = await client.query<{ name: string }>('SELECT name FROM public.schema_migrations');
    const done = new Set(rows.map((r) => r.name));
    const files = (await readdir(dir)).filter((f) => FILE.test(f)).sort();

    const applied: string[] = [];
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = await readFile(`${dir}/${file}`, 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO public.schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${(err as Error).message}`, { cause: err });
      }
      applied.push(file);
    }
    return applied;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => undefined);
    await client.end();
  }
}

// `npm run db:migrate` (root) or `npm run migrate -w @circle/api`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set. Check apps/api/.env.');
    process.exit(1);
  }
  migrate(url).then(
    (applied) => {
      console.warn(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.');
    },
    (err: unknown) => {
      console.error((err as Error).message);
      process.exit(1);
    },
  );
}
