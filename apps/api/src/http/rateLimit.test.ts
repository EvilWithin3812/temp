import express from 'express';
import { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { testEnv } from '../../test/env';
import { createLogger } from '../log';
import { errorHandler } from './errorHandler';
import { accountRateLimit } from './rateLimit';

const redis = new Redis(testEnv.redisUrl);
afterAll(() => redis.quit());

/** An app whose "signed-in" account id comes from a header (stands in for requireUser). */
function appWith(name: string, max: number, windowSec: number) {
  const app = express();
  app.use((req, _res, next) => {
    req.user = { accountId: req.get('X-Account') ?? '', authorId: 'author', kind: 'student', enrollment: null };
    next();
  });
  app.post('/', accountRateLimit(redis, { name, max, windowSec }), (_req, res) => {
    res.status(204).end();
  });
  app.use(errorHandler(createLogger('silent')));
  return app;
}

describe('accountRateLimit', () => {
  const name = `test-${Date.now()}`;

  it('counts per account and answers 429 with the minutes left', async () => {
    const app = appWith(name, 2, 3600);
    for (let i = 0; i < 2; i++) await request(app).post('/').set('X-Account', 'a1').expect(204);
    const over = await request(app).post('/').set('X-Account', 'a1').expect(429);
    expect(over.body.error).toEqual({ code: 'rate_limited', message: 'Slow down a bit, try again in 60 minutes.' });
    expect(over.headers['retry-after']).toMatch(/^(3599|3600)$/);
    await request(app).post('/').set('X-Account', 'a2').expect(204);
    expect(await redis.ttl(`rl:${name}:acct:a1`)).toBeGreaterThan(3590);
  });

  it('says "1 minute" when under a minute is left', async () => {
    const app = appWith(`${name}-short`, 1, 30);
    await request(app).post('/').set('X-Account', 'a1').expect(204);
    const over = await request(app).post('/').set('X-Account', 'a1').expect(429);
    expect(over.body.error.message).toBe('Slow down a bit, try again in 1 minute.');
    expect(Number(over.headers['retry-after'])).toBeLessThanOrEqual(30);
  });
});
