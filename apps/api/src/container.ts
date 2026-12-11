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
  createPeopleReport,
  createPgAccountsRepository,
  createPgPeopleRepository,
  type AccountsRepository,
  type AccountsService,
  type PeopleRepository,
} from './modules/accounts';
import {
  cachedSystemMetrics,
  withStoredCost,
  createAdminService,
  createMemoryAdminRepository,
  createPgAdminRepository,
  localSystemMetrics,
  type AdminRepository,
  type AdminService,
  type LiveSystemMetrics,
} from './modules/admin';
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
  createMemoryStatsRepository,
  createPgStatsRepository,
  createStatsCounter,
  type StatsRepository,
} from './modules/stats';
import {
  createMemoryThreadsRepository,
  createPgThreadsRepository,
  createReplyLookup,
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
  /** The admin page's activity counters (`stats.counts`, no person columns). */
  stats: StatsRepository;
  /** Read-only people figures for the admin page (identity tables). */
  people: PeopleRepository;
  /** Admin visits and the database size (identity). */
  admin: AdminRepository;
  /** Writes across content repositories as one unit (a post and its poll or photos, a listing or Lost & Found item and its photos). */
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
  /** The private admin page (read-only). */
  admin: AdminService;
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
 * Ride DMs are one per (ride, rider, host); a ride's group chat is not a DM: the rides module owns it.
 * Feed: threads reads posts through the feed's `PostLookup`; the feed gets reply counts and polls
 * through its `ReplyCounts` and `PostPolls` ports, which the threads and polls services satisfy.
 * Notifications: feed, threads, chat, rides, sports and lostfound send through its
 * `NotificationSender` (after their action commits; it never throws); it reads posts through the
 * same `PostLookup`, replies through threads' `ReplyLookup` and ended polls through its
 * `EndedPolls` port (the polls service). It imports none of them, so it is built first.
 * Photos: the feed, market and lostfound attach, show and delete them through media's
 * `MediaAttacher` (the media service), inside their own unit of work; media stores files in
 * `objects` (S3 or local).
 * Admin page counters: every module that counts gets the one `StatsCounter` (stats module), and
 * counts after its action succeeds; a failed count never fails the action.
 */
export function createModuleServices(
  repos: Repositories,
  opts: {
    now: Clock;
    log: Logger;
    onRevoked: (accountId: string) => Promise<void>;
    objects: ObjectStore;
    /** A flair on a metric not split by flair throws (dev and tests); production drops the flair. Default true. */
    strictStats?: boolean;
  },
): ModuleServices {
  const stats = createStatsCounter({ repo: repos.stats, now: opts.now, log: opts.log, strict: opts.strictStats ?? true });
  const accounts = createAccountsService({ repo: repos.accounts, now: opts.now, onRevoked: opts.onRevoked, stats });
  const posts = createPostLookup(repos.feed);
  const polls = createPollsService({ repo: repos.polls, stats, now: opts.now });
  const notifications = createNotificationsService({
    repo: repos.notifications,
    posts,
    replies: createReplyLookup(repos.threads),
    polls,
    log: opts.log,
    now: opts.now,
  });
  const dms = createDmDirectory({ repo: repos.chat, stats, now: opts.now });
  const media = createMediaService({ repo: repos.media, objects: opts.objects, now: opts.now });
  const market = createMarketService({
    repo: repos.market,
    accounts,
    dms,
    media,
    transaction: repos.transaction,
    stats,
    now: opts.now,
  });
  const sports = createSportsService({ repo: repos.sports, accounts, dms, stats, notifications, now: opts.now });
  const rides = createRidesService({ repo: repos.rides, accounts, dms, stats, notifications, now: opts.now });
  const lostFound = createLostFoundService({
    repo: repos.lostFound,
    accounts,
    dms,
    media,
    transaction: repos.transaction,
    stats,
    notifications,
    now: opts.now,
  });
  const threads = createThreadsService({ repo: repos.threads, posts, accounts, notifications, stats, now: opts.now });
  const feed = createFeedService({
    repo: repos.feed,
    accounts,
    replies: threads,
    polls,
    media,
    transaction: repos.transaction,
    stats,
    notifications,
    now: opts.now,
  });
  const chat = createChatService({
    repo: repos.chat,
    listings: market,
    matches: sports,
    rides,
    lostItems: lostFound,
    accounts,
    stats,
    notifications,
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
  /** The admin page's AWS numbers (CloudWatch, Cost Explorer). Default: none (localhost and tests). */
  system?: LiveSystemMetrics;
  /** See `createModuleServices`. Production passes false. */
  strictStats?: boolean;
  log: Logger;
  now: Clock;
}): Services {
  const { sessions } = deps.stores;
  const modules = createModuleServices(deps.repos, {
    now: deps.now,
    log: deps.log,
    objects: deps.objects,
    onRevoked: (accountId) => sessions.destroyAll(accountId),
    strictStats: deps.strictStats,
  });
  const auth = createAuthService({
    config: deps.config,
    microsoft: deps.microsoft,
    flows: deps.stores.flows,
    sessions,
    accounts: modules.accounts,
    log: deps.log,
  });
  const admin = createAdminService({
    people: createPeopleReport({ repo: deps.repos.people, now: deps.now }),
    stats: deps.repos.stats,
    repo: deps.repos.admin,
    // AWS numbers cached 5 minutes per process; cost read once a day for all (`stats.aws_cost`).
    system: cachedSystemMetrics(withStoredCost(deps.system ?? localSystemMetrics, deps.repos.admin, deps.now), deps.now),
    accounts: modules.accounts,
    now: deps.now,
  });
  return { ...modules, auth, admin };
}

/** Identity tables through `circle_identity`, content through `circle_content`. */
export function createPgRepositories(pools: { identity: Pool; content: Pool }): Repositories {
  const content = createDb(pools.content);
  return {
    accounts: createPgAccountsRepository(pools.identity),
    people: createPgPeopleRepository(pools.identity),
    admin: createPgAdminRepository(pools.identity),
    // The plain content pool, never the unit of work: a count can't join (or abort) a transaction.
    stats: createPgStatsRepository(pools.content),
    // On the shared `Db`, so a listing (or Lost & Found item) and its photos are one transaction.
    market: createPgMarketRepository(content),
    sports: createPgSportsRepository(pools.content),
    rides: createPgRidesRepository(pools.content),
    lostFound: createPgLostFoundRepository(content),
    feed: createPgFeedRepository(content),
    threads: createPgThreadsRepository(content),
    polls: createPgPollsRepository(content),
    notifications: createPgNotificationsRepository(content),
    media: createPgMediaRepository(content),
    chat: createPgChatRepository(pools.content),
    transaction: content,
  };
}

/** `now` stamps account creation (the people figures read it); default the system clock. */
export function createMemoryRepositories(now?: Clock): Repositories {
  const accounts = createMemoryAccountsRepository(now);
  return {
    accounts,
    people: accounts,
    admin: createMemoryAdminRepository(),
    stats: createMemoryStatsRepository(),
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
