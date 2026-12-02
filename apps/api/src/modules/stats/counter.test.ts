import { STAT_METRICS, type StatMetric } from '@circle/shared';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../../log';
import { createStatsCounter, FlairNotAllowed } from './counter';
import { createMemoryStatsRepository } from './memoryRepository';

const EVER = [new Date(0), new Date('2100-01-01T00:00:00Z')] as const;

function setup(opts: { strict?: boolean; at?: string } = {}) {
  const repo = createMemoryStatsRepository();
  const lines: string[] = [];
  const log = createLogger('info', { write: (l: string) => void lines.push(l) });
  const clock = { at: new Date(opts.at ?? '2026-12-02T04:10:00Z') };
  const stats = createStatsCounter({ repo, now: () => clock.at, log, strict: opts.strict ?? true });
  return { repo, stats, lines, clock };
}

describe('stats counter', () => {
  it('adds 1 (or n) to the metric for the current IST hour, which starts at :30 UTC', async () => {
    const { repo, stats } = setup({ at: '2026-12-02T04:10:00Z' }); // 09:40 IST
    await stats.count('reply.created');
    await stats.count('reply.created');
    await stats.count('media.photo', { n: 3 });
    expect(await repo.series(...EVER, 'hour')).toEqual([
      { metric: 'media.photo', at: new Date('2026-12-02T03:30:00Z'), n: 3 },
      { metric: 'reply.created', at: new Date('2026-12-02T03:30:00Z'), n: 2 },
    ]);
  });

  it('ignores a zero or invalid n (e.g. a post with no photos)', async () => {
    const { repo, stats } = setup();
    await stats.count('media.photo', { n: 0 });
    await stats.count('media.photo', { n: 1.5 });
    expect((await repo.totals(...EVER)).size).toBe(0);
  });

  it('splits only byFlair metrics by flair', async () => {
    const { repo, stats } = setup();
    await stats.count('post.created', { flair: 'question' });
    await stats.count('post.created', { flair: 'meme' });
    await stats.count('post.created', { flair: 'meme' });
    expect(await repo.flairs('post.created', ...EVER)).toEqual([
      { flair: 'meme', n: 2 },
      { flair: 'question', n: 1 },
    ]);
    expect((await repo.totals(...EVER)).get('post.created')).toBe(3);
  });

  it('refuses a flair on a metric not registered byFlair: throws in dev and tests', async () => {
    const { stats } = setup({ strict: true });
    // The types forbid it; a cast gets past them, and the runtime check still catches it.
    const count = stats.count as (m: StatMetric, o?: { flair?: string }) => Promise<void>;
    await expect(count('reply.created', { flair: 'question' })).rejects.toBeInstanceOf(FlairNotAllowed);
  });

  it('in production drops that flair, still counts, and logs the metric name only', async () => {
    const { repo, stats, lines } = setup({ strict: false });
    const count = stats.count as (m: StatMetric, o?: { flair?: string }) => Promise<void>;
    await count('reply.created', { flair: 'question' });
    expect((await repo.totals(...EVER)).get('reply.created')).toBe(1);
    expect(await repo.flairs('post.created', ...EVER)).toEqual([]);
    expect(lines.join('')).toContain('reply.created');
  });

  it('only post.created may be split by flair (the registry)', () => {
    const split = Object.entries(STAT_METRICS)
      .filter(([, def]) => 'byFlair' in def)
      .map(([m]) => m);
    expect(split).toEqual(['post.created']);
  });

  it('never throws when storing fails: the action it counts goes on', async () => {
    const { repo, stats, lines } = setup();
    repo.increment = async () => {
      throw new Error('connection to 10.0.0.1 refused for account 1234');
    };
    await expect(stats.count('dm.message')).resolves.toBeUndefined();
    const logged = lines.join('');
    expect(logged).toContain('stats: count failed');
    // No error message (it could carry anything), just its type.
    expect(logged).not.toContain('10.0.0.1');
  });
});
