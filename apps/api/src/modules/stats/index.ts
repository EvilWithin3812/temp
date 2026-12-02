// Public interface of the stats module (the admin page's activity counters). Other modules import from here only.
export type { CountOptions, FlairMetric, SeriesPoint, StatsCounter, StatsReader, StatsRepository } from './types';
export { createStatsCounter, FlairNotAllowed } from './counter';
export { createMemoryStatsRepository } from './memoryRepository';
export { createPgStatsRepository } from './pgRepository';
