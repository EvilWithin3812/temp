// CLI: npm run seed:dev -w @circle/api  (dev databases only)
import { systemClock } from '../clock';
import { loadConfig } from '../config';
import { createPgRepositories, createServices } from '../container';
import { seedDev } from './devSeed';
import { createPool } from './pool';

const config = loadConfig();
if (config.nodeEnv === 'production') {
  console.error('Refusing to seed dev accounts when NODE_ENV=production.');
  process.exit(1);
}

const pool = createPool(config.databaseUrl);
try {
  const repos = createPgRepositories(pool);
  const result = await seedDev(repos, createServices(repos, systemClock), systemClock);
  console.warn(`Seeded ${result.accounts} dev accounts, ${result.listings} new listings, ${result.matches} new matches.`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
