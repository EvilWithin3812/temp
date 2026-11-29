import { createApp } from './app';
import { systemClock } from './clock';
import { loadConfig } from './config';
import { createPgRepositories, createServices } from './container';
import { createPool } from './db/pool';
import { createLogger } from './log';
import { createMicrosoftClient } from './modules/auth';
import { createRedis } from './redis';

const config = loadConfig();
const log = createLogger(config.NODE_ENV === 'production' ? 'info' : 'debug');
const identityPool = createPool(config.IDENTITY_DATABASE_URL);
const contentPool = createPool(config.CONTENT_DATABASE_URL);
const redis = createRedis(config.REDIS_URL);

const { MICROSOFT_CLIENT_ID: clientId, MICROSOFT_CLIENT_SECRET: clientSecret } = config;
const microsoft = clientId && clientSecret ? createMicrosoftClient({ clientId, clientSecret }) : null;
if (!microsoft) log.warn('Microsoft sign-in is not configured (MICROSOFT_CLIENT_ID / MICROSOFT_CLIENT_SECRET); it answers 503.');

const services = createServices({
  repos: createPgRepositories({ identity: identityPool, content: contentPool }),
  redis,
  microsoft,
  config,
  log,
  now: systemClock,
});
const app = createApp({ config, services, redis, log });
const server = app.listen(config.PORT, () =>
  log.info({ port: config.PORT, authMode: config.AUTH_MODE }, 'api listening on /api'),
);

function shutdown(signal: string) {
  log.info({ signal }, 'shutting down');
  server.close(() => {
    Promise.allSettled([identityPool.end(), contentPool.end(), redis.quit()]).finally(() => process.exit(0));
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
