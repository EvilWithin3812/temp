import { Redis } from 'ioredis';

/** Sessions, sign-in flows and rate limits live here. */
export function createRedis(url: string): Redis {
  return new Redis(url, { maxRetriesPerRequest: 3 });
}

export type { Redis };
