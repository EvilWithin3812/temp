import express, { Router, type Express } from 'express';
import type { AuthMode } from './config';
import type { Services } from './container';
import { devRouter } from './auth/devRoutes';
import { requireUser } from './auth/requireUser';
import { errorHandler, notFoundHandler } from './http/errorHandler';
import { chatRouter } from './modules/chat';
import { marketRouter } from './modules/market';
import { sportsRouter } from './modules/sports';

export interface AppDeps {
  services: Services;
  authMode: AuthMode;
}

/** Builds the HTTP app from injected services (Postgres in the server, in-memory in tests). */
export function createApp({ services, authMode }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  const auth = requireUser(services.accounts, authMode);
  const api = Router();

  api.get('/health', (_req, res) => {
    res.json({ ok: true });
  });
  if (authMode === 'dev') api.use('/dev', devRouter(services.accounts));
  api.use('/', chatRouter(services.chat, auth));
  api.use('/market', marketRouter(services.market, auth));
  api.use('/sports', sportsRouter(services.sports, auth));
  api.use(notFoundHandler);

  app.use('/api', api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
