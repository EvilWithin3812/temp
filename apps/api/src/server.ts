import { createApp } from './app';
import { loadConfig } from './config';
import { createPool } from './db/pool';
import { createLogger } from './log';
import { createMicrosoftClient } from './modules/auth/microsoft';
import { createRedis } from './redis';

const config = loadConfig();
const log = createLogger(config.NODE_ENV === 'production' ? 'info' : 'debug');
const identityPool = createPool(config.IDENTITY_DATABASE_URL);
const redis = createRedis(config.REDIS_URL);
const microsoft = createMicrosoftClient({
  clientId: config.MICROSOFT_CLIENT_ID,
  clientSecret: config.MICROSOFT_CLIENT_SECRET,
});

const app = createApp({ config, identityPool, redis, log, microsoft });
const server = app.listen(config.PORT, () => log.info({ port: config.PORT }, 'api listening'));

function shutdown(signal: string) {
  log.info({ signal }, 'shutting down');
  server.close(() => {
    Promise.allSettled([identityPool.end(), redis.quit()]).finally(() => process.exit(0));
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
