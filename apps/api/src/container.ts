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
  createMemoryChatRepository,
  createPgChatRepository,
  type ChatRepository,
  type ChatService,
} from './modules/chat';
import {
  createMarketService,
  createMemoryMarketRepository,
  createPgMarketRepository,
  type MarketRepository,
  type MarketService,
} from './modules/market';

export interface Repositories {
  accounts: AccountsRepository;
  market: MarketRepository;
  chat: ChatRepository;
}

/** The feature modules, without sign-in. Enough for the dev seed. */
export interface ModuleServices {
  accounts: AccountsService;
  market: MarketService;
  chat: ChatService;
}

export interface Services extends ModuleServices {
  auth: AuthService;
}

/** Wires the module services together. The same wiring for Postgres and memory repositories. */
export function createModuleServices(
  repos: Repositories,
  opts: { now: Clock; onRevoked: (accountId: string) => Promise<void> },
): ModuleServices {
  const accounts = createAccountsService({ repo: repos.accounts, now: opts.now, onRevoked: opts.onRevoked });
  const market = createMarketService({ repo: repos.market, accounts, now: opts.now });
  const chat = createChatService({ repo: repos.chat, market, accounts, now: opts.now });
  return { accounts, market, chat };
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
    chat: createPgChatRepository(pools.content),
  };
}

export function createMemoryRepositories(): Repositories {
  return {
    accounts: createMemoryAccountsRepository(),
    market: createMemoryMarketRepository(),
    chat: createMemoryChatRepository(),
  };
}
