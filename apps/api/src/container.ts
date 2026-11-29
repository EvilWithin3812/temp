import type { Clock } from './clock';
import {
  createAccountsService,
  createMemoryAccountsRepository,
  createPgAccountsRepository,
  type AccountsRepository,
  type AccountsService,
} from './modules/accounts';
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
import type { Pool } from 'pg';

export interface Repositories {
  accounts: AccountsRepository;
  market: MarketRepository;
  chat: ChatRepository;
}

export interface Services {
  accounts: AccountsService;
  market: MarketService;
  chat: ChatService;
}

/** Wires the module services together. The same wiring for Postgres (server) and memory (tests). */
export function createServices(repos: Repositories, now: Clock): Services {
  const accounts = createAccountsService(repos.accounts);
  const market = createMarketService({ repo: repos.market, accounts, now });
  const chat = createChatService({ repo: repos.chat, market, accounts, now });
  return { accounts, market, chat };
}

export function createPgRepositories(pool: Pool): Repositories {
  return {
    accounts: createPgAccountsRepository(pool),
    market: createPgMarketRepository(pool),
    chat: createPgChatRepository(pool),
  };
}

export function createMemoryRepositories(): Repositories {
  return {
    accounts: createMemoryAccountsRepository(),
    market: createMemoryMarketRepository(),
    chat: createMemoryChatRepository(),
  };
}
