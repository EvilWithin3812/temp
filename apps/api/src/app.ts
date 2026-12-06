import cookieParser from 'cookie-parser';
import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import type { Config } from './config';
import type { Services } from './container';
import { cloudFrontOnly } from './http/cloudFront';
import { errorHandler, notFound } from './http/errorHandler';
import { originCheck } from './http/originCheck';
import type { RateLimitStore } from './http/rateLimit';
import { requestLog } from './http/requestLog';
import type { Logger } from './log';
import { meRouter } from './modules/accounts';
import { adminRouter, requireAdmin } from './modules/admin';
import { AUTH_BASE_PATH, authRouter, devRouter, requireUser } from './modules/auth';
import { chatRouter } from './modules/chat';
import { feedRouter, SHARE_BASE_PATH, shareRouter } from './modules/feed';
import { SHARE_LINKS_BASE_PATH, shareLinksRouter } from './http/shareLinks';
import { lostFoundRouter } from './modules/lostfound';
import { marketRouter } from './modules/market';
import { localMediaFiles, localUploadRouter, mediaRouter, type DevObjectStore } from './modules/media';
import { notificationSettingsRouter, notificationsRouter } from './modules/notifications';
import { ridesRouter } from './modules/rides';
import { sportsRouter } from './modules/sports';
import { threadsRouter } from './modules/threads';

export interface AppDeps {
  config: Pick<Config, 'PUBLIC_ORIGIN' | 'AUTH_MODE'> & Partial<Pick<Config, 'ORIGIN_VERIFY_SECRET' | 'ADMIN_ACCOUNT_IDS'>>;
  services: Services;
  /** Rate limits (per IP on sign-in and shared links, per account in the feed). */
  rateLimits: RateLimitStore;
  /**
   * Dev and tests only (no MEDIA_BUCKET): the local photo store, which also needs the upload
   * route that stands in for S3 and `/media/*` files. Never given in production.
   */
  localMedia?: DevObjectStore;
  log: Logger;
}

/**
 * Builds the HTTP app from injected services (Postgres in the server, memory or Postgres in
 * tests). Everything lives under `/api`, except shared post links (`/p/:id`) and, locally,
 * `/media`. The browser reaches it on PUBLIC_ORIGIN (in dev through the Vite proxy), so there is
 * one origin and no CORS.
 */
export function createApp({ config, services, rateLimits, localMedia, log }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  // On AWS, only CloudFront may reach the API (localhost has no secret, so this is skipped).
  if (config.ORIGIN_VERIFY_SECRET) app.use(cloudFrontOnly(config.ORIGIN_VERIFY_SECRET));
  app.use(helmet());
  app.use(cookieParser());
  app.use(express.json({ limit: '10kb' }));
  app.use(requestLog(log));
  app.use(originCheck(config.PUBLIC_ORIGIN));

  app.use(
    AUTH_BASE_PATH,
    authRouter({ auth: services.auth, rateLimits, secureCookies: config.PUBLIC_ORIGIN.startsWith('https://') }),
  );

  const signedIn = requireUser(services.auth);
  const api = Router();
  api.get('/health', (_req, res) => {
    res.json({ ok: true });
  });
  if (config.AUTH_MODE === 'dev') api.use('/dev', devRouter(services.accounts));
  api.use('/', chatRouter(services.chat, signedIn));
  api.use('/market', marketRouter(services.market, signedIn));
  api.use('/sports', sportsRouter(services.sports, signedIn));
  api.use('/rides', ridesRouter(services.rides, signedIn));
  api.use('/lost', lostFoundRouter(services.lostFound, signedIn));
  // Replies first: the threads router only takes `/posts/:id/replies…`, so each request signs in once.
  api.use('/feed', threadsRouter(services.threads, signedIn, rateLimits));
  api.use('/feed', feedRouter(services.feed, signedIn, rateLimits));
  api.use('/notifications', notificationsRouter(services.notifications, signedIn));
  // My own settings: visibility (accounts) and bell switches (notifications); each router signs in only its own path.
  api.use('/me', meRouter(services.accounts, signedIn, rateLimits));
  api.use('/me', notificationSettingsRouter(services.notifications, signedIn, rateLimits));
  // The dev upload route first: `mediaRouter` signs in everything under `/media`.
  if (localMedia) api.use('/media/local-upload', localUploadRouter(localMedia));
  api.use('/media', mediaRouter(services.media, signedIn, rateLimits));
  // The private admin page: admins only; anyone else gets the unknown-address 404.
  const adminOnly = requireAdmin({ auth: services.auth, adminIds: new Set(config.ADMIN_ACCOUNT_IDS ?? []), admin: services.admin, log });
  api.use('/admin', adminRouter(services.admin, adminOnly));
  app.use('/api', api);
  // Shared post links: the public link-preview page (CloudFront sends `/p/*` here; Vite proxies it in dev).
  app.use(SHARE_BASE_PATH, shareRouter(services.feed, rateLimits, config.PUBLIC_ORIGIN));
  app.use(
    SHARE_LINKS_BASE_PATH,
    shareLinksRouter(
      {
        ride: (id) => services.rides.linkPreview(id),
        game: (id) => services.sports.linkPreview(id),
        sell: (id) => services.market.linkPreview(id),
        lost: (id) => services.lostFound.linkPreview(id),
      },
      rateLimits,
      config.PUBLIC_ORIGIN,
    ),
  );
  // On AWS, CloudFront serves `/media/*` from S3; locally the API does (the Vite server proxies it).
  if (localMedia) app.use('/media', localMediaFiles(localMedia));

  app.use(notFound);
  app.use(errorHandler(log));
  return app;
}
