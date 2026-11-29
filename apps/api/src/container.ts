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
  createDmDirectory,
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
import {
  createMemorySportsRepository,
  createPgSportsRepository,
  createSportsService,
  type SportsRepository,
  type SportsService,
} from './modules/sports';
import type { Pool } from 'pg';

export interface Repositories {
  accounts: AccountsRepository;
  market: MarketRepository;
  sports: SportsRepository;
  chat: ChatRepository;
}

export interface Services {
  accounts: AccountsService;
  market: MarketService;
  sports: SportsService;
  chat: ChatService;
}

/** Wires the module services together. The same wiring for Postgres (server) and memory (tests). */
export function createServices(repos: Repositories, now: Clock): Services {
  const accounts = createAccountsService(repos.accounts);
  // Dependencies point one way: market and sports open DMs through chat's directory; chat reads
  // their subjects through its own ports (`ListingSubjects`, `MatchSubjects`), satisfied here.
  const dms = createDmDirectory({ repo: repos.chat, now });
  const market = createMarketService({ repo: repos.market, accounts, dms, now });
  const sports = createSportsService({ repo: repos.sports, accounts, dms, now });
  const chat = createChatService({ repo: repos.chat, listings: market, matches: sports, accounts, now });
  return { accounts, market, sports, chat };
}

export function createPgRepositories(pool: Pool): Repositories {
  return {
    accounts: createPgAccountsRepository(pool),
    market: createPgMarketRepository(pool),
    sports: createPgSportsRepository(pool),
    chat: createPgChatRepository(pool),
  };
}

export function createMemoryRepositories(): Repositories {
  return {
    accounts: createMemoryAccountsRepository(),
    market: createMemoryMarketRepository(),
    sports: createMemorySportsRepository(),
    chat: createMemoryChatRepository(),
  };
}
