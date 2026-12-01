// CLI: `npm run db:seed` (root) or `npm run seed:dev -w @circle/api`. Dev databases only.
import { systemClock } from '../clock';
import { loadConfig } from '../config';
import { createModuleServices, createPgRepositories } from '../container';
import { createLogger } from '../log';
import { createMediaStorage } from '../modules/media';
import { seedDev } from './devSeed';
import { createPool } from './pool';

const config = loadConfig();
if (config.NODE_ENV === 'production') {
  console.error('Refusing to seed dev accounts when NODE_ENV=production.');
  process.exit(1);
}

if (!config.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Check apps/api/.env.');
  process.exit(1);
}

// The owner connection, for both identity and content tables.
const pool = createPool(config.DATABASE_URL);
try {
  const repos = createPgRepositories({ identity: pool, content: pool });
  // The seed never suspends or deactivates anyone, so there are no sessions to revoke. It adds no photos.
  const services = createModuleServices(repos, {
    now: systemClock,
    log: createLogger(),
    onRevoked: async () => {},
    objects: createMediaStorage(config, systemClock).objects,
  });
  const result = await seedDev(repos, services);
  console.warn(`Seeded ${result.accounts} dev accounts, ${result.listings} new listings, ${result.matches} new matches, ${result.rides} new rides, ${result.lostItems} new lost & found posts, ${result.posts} new feed posts.`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
