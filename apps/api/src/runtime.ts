import { CloudWatchClient } from '@aws-sdk/client-cloudwatch';
import { CostExplorerClient } from '@aws-sdk/client-cost-explorer';
import type { Express } from 'express';
import { createApp } from './app';
import { systemClock } from './clock';
import type { Config } from './config';
import { createPgExpiringStores, createPgRepositories, createServices, type Services } from './container';
import { createPool } from './db/pool';
import { createLogger, type Logger } from './log';
import { createAwsSystemMetrics, localSystemMetrics, type LiveSystemMetrics } from './modules/admin';
import { createMicrosoftClient } from './modules/auth';
import { createMediaStorage } from './modules/media';

export interface Runtime {
  app: Express;
  /** The services, for jobs that run outside a request (the hourly chat clean-up). */
  services: Services;
  log: Logger;
  /** Closes the database pools. */
  close(): Promise<void>;
}

/**
 * The API with its real connections, built from config. Shared by both entries: `server.ts`
 * (localhost, a long-running server) and `lambda.ts` (AWS Lambda behind CloudFront).
 */
/**
 * The admin page's AWS numbers: on AWS (the Lambda sets STATS_FUNCTION_NAME) from CloudWatch and
 * Cost Explorer; on localhost none (every AWS number null). CloudFront metrics and Cost Explorer
 * live in us-east-1 whatever the API's region.
 */
function systemMetrics(config: Config, log: Logger): LiveSystemMetrics {
  if (!config.STATS_FUNCTION_NAME) return localSystemMetrics;
  return createAwsSystemMetrics({
    cw: new CloudWatchClient({}),
    cwGlobal: new CloudWatchClient({ region: 'us-east-1' }),
    ce: new CostExplorerClient({ region: 'us-east-1' }),
    names: {
      functionName: config.STATS_FUNCTION_NAME,
      distributionId: config.STATS_DISTRIBUTION_ID,
      mediaBucket: config.MEDIA_BUCKET,
      alarmPrefix: config.STATS_ALARM_PREFIX,
    },
    now: systemClock,
    log,
  });
}

export function createRuntime(config: Config): Runtime {
  const log = createLogger(config.NODE_ENV === 'production' ? 'info' : 'debug');
  const identityPool = createPool(config.IDENTITY_DATABASE_URL, config.DB_POOL_MAX);
  const contentPool = createPool(config.CONTENT_DATABASE_URL, config.DB_POOL_MAX);
  const stores = createPgExpiringStores(identityPool, systemClock);

  const { MICROSOFT_CLIENT_ID: clientId, MICROSOFT_CLIENT_SECRET: clientSecret } = config;
  const microsoft = clientId && clientSecret ? createMicrosoftClient({ clientId, clientSecret }) : null;
  if (!microsoft) log.warn('Microsoft sign-in is not configured (MICROSOFT_CLIENT_ID / MICROSOFT_CLIENT_SECRET); it answers 503.');

  // S3 when MEDIA_BUCKET is set (required in production); otherwise files in MEDIA_DIR.
  const media = createMediaStorage(config, systemClock);
  if (media.local) log.info('Photos are stored on local disk (MEDIA_BUCKET is not set).');

  const services = createServices({
    system: systemMetrics(config, log),
    strictStats: config.NODE_ENV !== 'production',
    repos: createPgRepositories({ identity: identityPool, content: contentPool }),
    stores,
    microsoft,
    config,
    objects: media.objects,
    log,
    now: systemClock,
  });
  const localMedia = config.NODE_ENV === 'production' ? undefined : (media.local ?? undefined);
  const app = createApp({ config, services, rateLimits: stores.rateLimits, localMedia, log });
  return {
    app,
    services,
    log,
    close: async () => {
      await Promise.allSettled([identityPool.end(), contentPool.end()]);
    },
  };
}
