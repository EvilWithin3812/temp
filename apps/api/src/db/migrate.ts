// CLI: npm run migrate -w @circle/api
import { loadConfig } from '../config';
import { runMigrations } from './migrations';
import { createPool } from './pool';

const pool = createPool(loadConfig().databaseUrl);
try {
  const applied = await runMigrations(pool);
  console.warn(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.');
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
