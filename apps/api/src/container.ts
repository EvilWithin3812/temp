import type { Redis } from 'ioredis';
import type { Pool } from 'pg';
import type { Clock } from './clock';
import type { Config } from './config';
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
  createFlowStore,
  createSessionStore,
  type AuthService,
  type MicrosoftClient,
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

export interface Repositories {
  accounts: AccountsRepository;
  market: MarketRepository;
  sports: SportsRepository;
  rides: RidesRepository;
  lostFound: LostFoundRepository;
  feed: FeedRepository;
  chat: ChatRepository;
}

/** The feature modules, without sign-in. Enough for the dev seed. */
export interface ModuleServices {
  accounts: AccountsService;
  market: MarketService;
  sports: SportsService;
  rides: RidesService;
  lostFound: LostFoundService;
  feed: FeedService;
  chat: ChatService;
}

export interface Services extends ModuleServices {
  auth: AuthService;
}

/**
 * Wires the module services together. The same wiring for Postgres and memory repositories.
 * DMs: market, sports, rides and lostfound open them through chat's `DmDirectory`; chat reads their
 * subjects through its own ports (`ListingSubjects`, `MatchSubjects`, `RideSubjects`,
 * `LostItemSubjects`), which their
 * services satisfy. So chat imports none of them, and they import only chat's `DmDirectory`.
 * (Rides reuses sports' join-request state machine for seat requests.)
 */
export function createModuleServices(
  repos: Repositories,
  opts: { now: Clock; onRevoked: (accountId: string) => Promise<void> },
): ModuleServices {
  const accounts = createAccountsService({ repo: repos.accounts, now: opts.now, onRevoked: opts.onRevoked });
  const dms = createDmDirectory({ repo: repos.chat, now: opts.now });
  const market = createMarketService({ repo: repos.market, accounts, dms, now: opts.now });
  const sports = createSportsService({ repo: repos.sports, accounts, dms, now: opts.now });
  const rides = createRidesService({ repo: repos.rides, accounts, dms, now: opts.now });
  const lostFound = createLostFoundService({ repo: repos.lostFound, accounts, dms, now: opts.now });
  const feed = createFeedService({ repo: repos.feed, accounts, now: opts.now });
  const chat = createChatService({
    repo: repos.chat,
    listings: market,
    matches: sports,
    rides,
    lostItems: lostFound,
    accounts,
    now: opts.now,
  });
  return { accounts, market, sports, rides, lostFound, feed, chat };
}

/** Everything the app needs: the modules plus auth (sessions and sign-in flows live in Redis). */
export function createServices(deps: {
  repos: Repositories;
  redis: Redis;
  /** Null when Microsoft isn't configured: sign-in then answers 503. */
  microsoft: MicrosoftClient | null;
  config: Pick<Config, 'PUBLIC_ORIGIN' | 'AUTH_MODE'>;
  log: Logger;
  now: Clock;
}): Services {
  const sessions = createSessionStore(deps.redis);
  const modules = createModuleServices(deps.repos, {
    now: deps.now,
    onRevoked: (accountId) => sessions.destroyAll(accountId),
  });
  const auth = createAuthService({
    config: deps.config,
    microsoft: deps.microsoft,
    flows: createFlowStore(deps.redis),
    sessions,
    accounts: modules.accounts,
    log: deps.log,
  });
  return { ...modules, auth };
}

/** Identity tables through `circle_identity`, content through `circle_content`. */
export function createPgRepositories(pools: { identity: Pool; content: Pool }): Repositories {
  return {
    accounts: createPgAccountsRepository(pools.identity),
    market: createPgMarketRepository(pools.content),
    sports: createPgSportsRepository(pools.content),
    rides: createPgRidesRepository(pools.content),
    lostFound: createPgLostFoundRepository(pools.content),
    feed: createPgFeedRepository(pools.content),
    chat: createPgChatRepository(pools.content),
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
    chat: createMemoryChatRepository(),
  };
}
