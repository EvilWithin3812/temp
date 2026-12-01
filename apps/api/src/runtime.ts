import type { Express } from 'express';
import { createApp } from './app';
import { systemClock } from './clock';
import type { Config } from './config';
import { createPgExpiringStores, createPgRepositories, createServices } from './container';
import { createPool } from './db/pool';
import { createLogger, type Logger } from './log';
import { createMicrosoftClient } from './modules/auth';

export interface Runtime {
  app: Express;
  log: Logger;
  /** Closes the database pools. */
  close(): Promise<void>;
}

/**
 * The API with its real connections, built from config. Shared by both entries: `server.ts`
 * (localhost, a long-running server) and `lambda.ts` (AWS Lambda behind CloudFront).
 */
export function createRuntime(config: Config): Runtime {
  const log = createLogger(config.NODE_ENV === 'production' ? 'info' : 'debug');
  const identityPool = createPool(config.IDENTITY_DATABASE_URL, config.DB_POOL_MAX);
  const contentPool = createPool(config.CONTENT_DATABASE_URL, config.DB_POOL_MAX);
  const stores = createPgExpiringStores(identityPool, systemClock);

  const { MICROSOFT_CLIENT_ID: clientId, MICROSOFT_CLIENT_SECRET: clientSecret } = config;
  const microsoft = clientId && clientSecret ? createMicrosoftClient({ clientId, clientSecret }) : null;
  if (!microsoft) log.warn('Microsoft sign-in is not configured (MICROSOFT_CLIENT_ID / MICROSOFT_CLIENT_SECRET); it answers 503.');

  const services = createServices({
    repos: createPgRepositories({ identity: identityPool, content: contentPool }),
    stores,
    microsoft,
    config,
    log,
    now: systemClock,
  });
  const app = createApp({ config, services, rateLimits: stores.rateLimits, log });
  return {
    app,
    log,
    close: async () => {
      await Promise.allSettled([identityPool.end(), contentPool.end()]);
    },
  };
}
