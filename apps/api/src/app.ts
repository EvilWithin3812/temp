import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Redis } from 'ioredis';
import type { Pool } from 'pg';
import type { Config } from './config';
import { errorHandler, notFound } from './http/errorHandler';
import { originCheck } from './http/originCheck';
import { requestLog } from './http/requestLog';
import type { Logger } from './log';
import { createAccountsService } from './modules/accounts/service';
import { createFlowStore } from './modules/auth/flowStore';
import type { MicrosoftClient } from './modules/auth/microsoft';
import { authRouter } from './modules/auth/routes';
import { createAuthService } from './modules/auth/service';
import { createSessionStore } from './modules/auth/sessions';

export type AppDeps = {
  config: Pick<Config, 'API_ORIGIN' | 'WEB_ORIGIN'>;
  /** Connected as `circle_identity`. */
  identityPool: Pool;
  redis: Redis;
  log: Logger;
  microsoft: MicrosoftClient;
  now?: () => Date;
};

/** Builds the app from its dependencies, so tests can pass real databases and a fake Microsoft. */
export function createApp(deps: AppDeps): Express {
  const { config, redis, log } = deps;

  const sessions = createSessionStore(redis);
  const accounts = createAccountsService({
    pool: deps.identityPool,
    ...(deps.now && { now: deps.now }),
    onRevoked: (accountId) => sessions.destroyAll(accountId),
  });
  const auth = createAuthService({
    config,
    microsoft: deps.microsoft,
    flows: createFlowStore(redis),
    sessions,
    accounts,
    log,
  });

  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: config.WEB_ORIGIN, credentials: true }));
  app.use(cookieParser());
  app.use(express.json({ limit: '10kb' }));
  app.use(requestLog(log));
  app.use(originCheck(config.WEB_ORIGIN));

  app.use('/auth', authRouter({ auth, redis, secureCookies: config.API_ORIGIN.startsWith('https://') }));

  app.use(notFound);
  app.use(errorHandler(log));
  return app;
}
