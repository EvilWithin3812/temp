import type { Pool } from 'pg';
import type { Clock } from './clock';
import type { Config } from './config';
import { createDb, memoryUnitOfWork, type UnitOfWork } from './db/transaction';
import { createMemoryRateLimitStore, type MemoryRateLimitStore } from './http/memoryRateLimitStore';
import { createPgRateLimitStore } from './http/pgRateLimitStore';
import type { RateLimitStore } from './http/rateLimit';
import type { Logger } from './log';
import {
  createAccountsService,
  createMemoryAccountsRepository,
  createPgAccountsRepository,
  type AccountsRepository,
  type AccountsService,
} from './modules/accounts';
import {
  createAuthService,
  createMemoryFlowStore,
  createMemorySessionStore,
  createPgFlowStore,
  createPgSessionStore,
  type AuthService,
  type FlowStore,
  type MicrosoftClient,
  type SessionStore,
} from './modules/auth';
import {
  createChatService,
  createDmDirectory,
  createMemoryChatRepository,
  createPgChatRepository,
  type ChatRepository,
  type ChatService,
} from './modules/chat';
import {
  createFeedService,
  createMemoryFeedRepository,
  createPostLookup,
  createPgFeedRepository,
  type FeedRepository,
  type FeedService,
} from './modules/feed';
import {
  createLostFoundService,
  createMemoryLostFoundRepository,
  createPgLostFoundRepository,
  type LostFoundRepository,
  type LostFoundService,
} from './modules/lostfound';
import {
  createMarketService,
  createMemoryMarketRepository,
  createPgMarketRepository,
  type MarketRepository,
  type MarketService,
} from './modules/market';
import {
  createMediaService,
  createMemoryMediaRepository,
  createPgMediaRepository,
  type MediaRepository,
  type MediaService,
  type ObjectStore,
} from './modules/media';
import {
  createMemoryNotificationsRepository,
  createNotificationsService,
  createPgNotificationsRepository,
  type NotificationsRepository,
  type NotificationsService,
} from './modules/notifications';
import {
  createMemoryPollsRepository,
  createPgPollsRepository,
  createPollsService,
  type PollsRepository,
  type PollsService,
} from './modules/polls';
import {
  createMemoryRidesRepository,
  createPgRidesRepository,
  createRidesService,
  type RidesRepository,
  type RidesService,
} from './modules/rides';
import {
  createMemorySportsRepository,
  createPgSportsRepository,
  createSportsService,
  type SportsRepository,
  type SportsService,
} from './modules/sports';
import {
  createMemoryThreadsRepository,
  createPgThreadsRepository,
  createThreadsService,
  type ThreadsRepository,
  type ThreadsService,
} from './modules/threads';

export interface Repositories {
  accounts: AccountsRepository;
  market: MarketRepository;
  sports: SportsRepository;
  rides: RidesRepository;
  lostFound: LostFoundRepository;
  feed: FeedRepository;
  threads: ThreadsRepository;
  polls: PollsRepository;
  notifications: NotificationsRepository;
  media: MediaRepository;
  chat: ChatRepository;
  /** Writes across content repositories as one unit (a post and its poll or photos, a listing and its photos). */
  transaction: UnitOfWork;
}

/** The feature modules, without sign-in. Enough for the dev seed. */
export interface ModuleServices {
  accounts: AccountsService;
  market: MarketService;
  sports: SportsService;
  rides: RidesService;
  lostFound: LostFoundService;
  feed: FeedService;
  threads: ThreadsService;
  polls: PollsService;
  notifications: NotificationsService;
  media: MediaService;
  chat: ChatService;
}

export interface Services extends ModuleServices {
  auth: AuthService;
}

/**
 * Short-lived state with its own expiry: sessions, sign-in flows (auth) and rate-limit counters
 * (http). On Postgres these are identity tables (migration 010), reached only through the identity pool.
 */
export interface ExpiringStores {
  sessions: SessionStore;
  flows: FlowStore;
  rateLimits: RateLimitStore;
}

/**
 * Wires the module services together. The same wiring for Postgres and memory repositories.
 * DMs: market, sports, rides and lostfound open them through chat's `DmDirectory`; chat reads their
 * subjects through its own ports (`ListingSubjects`, `MatchSubjects`, `RideSubjects`,
 * `LostItemSubjects`), which their
 * services satisfy. So chat imports none of them, and they import only chat's `DmDirectory`.
 * (Rides reuses sports' join-request state machine for seat requests.)
 * Feed: threads reads posts through the feed's `PostLookup`; the feed gets reply counts and polls
 * through its `ReplyCounts` and `PostPolls` ports, which the threads and polls services satisfy.
 * Notifications: threads sends through its `NotificationSender`; it reads posts through the same
 * `PostLookup` and ended polls through its `EndedPolls` port (the polls service). It imports none of them.
 * Photos: the feed and market attach, show and delete them through media's `MediaAttacher` (the
 * media service), inside their own unit of work; media stores files in `objects` (S3 or local).
 */
export function createModuleServices(
  repos: Repositories,
  opts: { now: Clock; log: Logger; onRevoked: (accountId: string) => Promise<void>; objects: ObjectStore },
): ModuleServices {
  const accounts = createAccountsService({ repo: repos.accounts, now: opts.now, onRevoked: opts.onRevoked });
  const dms = createDmDirectory({ repo: repos.chat, now: opts.now });
  const media = createMediaService({ repo: repos.media, objects: opts.objects, now: opts.now });
  const market = createMarketService({
    repo: repos.market,
    accounts,
    dms,
    media,
    transaction: repos.transaction,
    now: opts.now,
  });
  const sports = createSportsService({ repo: repos.sports, accounts, dms, now: opts.now });
  const rides = createRidesService({ repo: repos.rides, accounts, dms, now: opts.now });
  const lostFound = createLostFoundService({ repo: repos.lostFound, accounts, dms, now: opts.now });
  const posts = createPostLookup(repos.feed);
  const polls = createPollsService({ repo: repos.polls, now: opts.now });
  const notifications = createNotificationsService({ repo: repos.notifications, posts, polls, log: opts.log, now: opts.now });
  const threads = createThreadsService({ repo: repos.threads, posts, accounts, notifications, now: opts.now });
  const feed = createFeedService({
    repo: repos.feed,
    accounts,
    replies: threads,
    polls,
    media,
    transaction: repos.transaction,
    now: opts.now,
  });
  const chat = createChatService({
    repo: repos.chat,
    listings: market,
    matches: sports,
    rides,
    lostItems: lostFound,
    accounts,
    now: opts.now,
  });
  return { accounts, market, sports, rides, lostFound, feed, threads, polls, notifications, media, chat };
}

/** Everything the app needs: the modules plus auth (on the given sessions and sign-in flows). */
export function createServices(deps: {
  repos: Repositories;
  stores: Pick<ExpiringStores, 'sessions' | 'flows'>;
  /** Null when Microsoft isn't configured: sign-in then answers 503. */
  microsoft: MicrosoftClient | null;
  config: Pick<Config, 'PUBLIC_ORIGIN' | 'AUTH_MODE'>;
  /** Where photos are stored (`createMediaStorage`: S3, or a local folder in dev). */
  objects: ObjectStore;
  log: Logger;
  now: Clock;
}): Services {
  const { sessions } = deps.stores;
  const modules = createModuleServices(deps.repos, {
    now: deps.now,
    log: deps.log,
    objects: deps.objects,
    onRevoked: (accountId) => sessions.destroyAll(accountId),
  });
  const auth = createAuthService({
    config: deps.config,
    microsoft: deps.microsoft,
    flows: deps.stores.flows,
    sessions,
    accounts: modules.accounts,
    log: deps.log,
  });
  return { ...modules, auth };
}

/** Identity tables through `circle_identity`, content through `circle_content`. */
export function createPgRepositories(pools: { identity: Pool; content: Pool }): Repositories {
  const content = createDb(pools.content);
  return {
    accounts: createPgAccountsRepository(pools.identity),
    // On the shared `Db`, so a listing and its photos are one transaction.
    market: createPgMarketRepository(content),
    sports: createPgSportsRepository(pools.content),
    rides: createPgRidesRepository(pools.content),
    lostFound: createPgLostFoundRepository(pools.content),
    feed: createPgFeedRepository(content),
    threads: createPgThreadsRepository(content),
    polls: createPgPollsRepository(content),
    notifications: createPgNotificationsRepository(content),
    media: createPgMediaRepository(content),
    chat: createPgChatRepository(pools.content),
    transaction: content,
  };
}

export function createMemoryRepositories(): Repositories {
  return {
    accounts: createMemoryAccountsRepository(),
    market: createMemoryMarketRepository(),
    sports: createMemorySportsRepository(),
    rides: createMemoryRidesRepository(),
    lostFound: createMemoryLostFoundRepository(),
    feed: createMemoryFeedRepository(),
    threads: createMemoryThreadsRepository(),
    polls: createMemoryPollsRepository(),
    notifications: createMemoryNotificationsRepository(),
    media: createMemoryMediaRepository(),
    chat: createMemoryChatRepository(),
    transaction: memoryUnitOfWork,
  };
}

/** Sessions, sign-in flows and rate limits on Postgres, through the identity pool only (never content). */
export function createPgExpiringStores(identity: Pool, now: Clock): ExpiringStores {
  return {
    sessions: createPgSessionStore(identity, now),
    flows: createPgFlowStore(identity, now),
    rateLimits: createPgRateLimitStore(identity, now),
  };
}

export function createMemoryExpiringStores(now: Clock): ExpiringStores & { rateLimits: MemoryRateLimitStore } {
  return {
    sessions: createMemorySessionStore(now),
    flows: createMemoryFlowStore(now),
    rateLimits: createMemoryRateLimitStore(now),
  };
}
