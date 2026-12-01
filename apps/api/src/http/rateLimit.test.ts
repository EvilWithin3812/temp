import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../log';
import { errorHandler } from './errorHandler';
import { createMemoryRateLimitStore } from './memoryRateLimitStore';
import { accountLimitKey, accountRateLimit, ipLimitKey, rateLimit } from './rateLimit';

const A1 = '3f2a9c1e-8b4d-4e6f-9a0b-1c2d3e4f5a61';
const A2 = '7d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f02';

function setup() {
  let nowMs = Date.UTC(2026, 10, 1, 10);
  const store = createMemoryRateLimitStore(() => new Date(nowMs));
  return {
    store,
    advance(ms: number) {
      nowMs += ms;
    },
  };
}

/** An app whose "signed-in" account id comes from a header (stands in for requireUser). */
function accountApp(store: ReturnType<typeof setup>['store'], max: number, windowSec: number) {
  const app = express();
  app.use((req, _res, next) => {
    req.user = { accountId: req.get('X-Account') ?? '', authorId: 'author', kind: 'student', enrollment: null };
    next();
  });
  app.post('/', accountRateLimit(store, { name: 'test', max, windowSec }), (_req, res) => {
    res.status(204).end();
  });
  app.use(errorHandler(createLogger('silent')));
  return app;
}

function ipApp(store: ReturnType<typeof setup>['store'], max: number, windowSec: number) {
  const app = express();
  app.get('/', rateLimit(store, { name: 'test', max, windowSec }), (_req, res) => {
    res.status(204).end();
  });
  app.use(errorHandler(createLogger('silent')));
  return app;
}

describe('accountRateLimit', () => {
  it('counts per account and answers 429 with the minutes left', async () => {
    const { store } = setup();
    const app = accountApp(store, 2, 3600);
    for (let i = 0; i < 2; i++) await request(app).post('/').set('X-Account', A1).expect(204);
    const over = await request(app).post('/').set('X-Account', A1).expect(429);
    expect(over.body.error).toEqual({ code: 'rate_limited', message: 'Slow down a bit, try again in 60 minutes.' });
    expect(over.headers['retry-after']).toBe('3600');
    await request(app).post('/').set('X-Account', A2).expect(204);
    expect(store.hitsOf(accountLimitKey('test', A1))).toBe(3);
  });

  it('Retry-After and the message come from what is left of the window', async () => {
    const t = setup();
    const app = accountApp(t.store, 1, 3600);
    await request(app).post('/').set('X-Account', A1).expect(204);
    t.advance(3600_000 - 125_000);
    const over = await request(app).post('/').set('X-Account', A1).expect(429);
    expect(over.headers['retry-after']).toBe('125');
    expect(over.body.error.message).toBe('Slow down a bit, try again in 3 minutes.');
  });

  it('says "1 minute" when under a minute is left', async () => {
    const t = setup();
    const app = accountApp(t.store, 1, 30);
    await request(app).post('/').set('X-Account', A1).expect(204);
    t.advance(5_000);
    const over = await request(app).post('/').set('X-Account', A1).expect(429);
    expect(over.body.error.message).toBe('Slow down a bit, try again in 1 minute.');
    expect(over.headers['retry-after']).toBe('25');
  });

  it('a new window starts once the old one ends', async () => {
    const t = setup();
    const app = accountApp(t.store, 1, 60);
    await request(app).post('/').set('X-Account', A1).expect(204);
    await request(app).post('/').set('X-Account', A1).expect(429);
    t.advance(60_000);
    await request(app).post('/').set('X-Account', A1).expect(204);
  });
});

describe('rateLimit (per IP)', () => {
  it('answers 429 with Retry-After of the whole window, then lets through after it', async () => {
    const t = setup();
    const app = ipApp(t.store, 2, 60);
    await request(app).get('/').expect(204);
    await request(app).get('/').expect(204);
    const over = await request(app).get('/').expect(429);
    expect(over.body.error).toEqual({ code: 'rate_limited', message: 'Too many attempts. Wait a minute and try again.' });
    expect(over.headers['retry-after']).toBe('60');
    t.advance(60_000);
    await request(app).get('/').expect(204);
  });
});

describe('stored keys', () => {
  it('hold a hash of the IP or account id, never the raw value', () => {
    const ip = '203.0.113.7';
    expect(ipLimitKey('auth_start', ip)).toMatch(/^rl:auth_start:ip:[0-9a-f]{64}$/);
    expect(ipLimitKey('auth_start', ip)).not.toContain(ip);
    expect(accountLimitKey('feed-post', A1)).toMatch(/^rl:feed-post:acct:[0-9a-f]{64}$/);
    expect(accountLimitKey('feed-post', A1)).not.toContain(A1);
    expect(accountLimitKey('feed-post', A1)).not.toBe(accountLimitKey('feed-post', A2));
  });

  it('the middleware counts under the hashed key', async () => {
    const { store } = setup();
    await request(accountApp(store, 5, 60)).post('/').set('X-Account', A1).expect(204);
    expect(store.hitsOf(accountLimitKey('test', A1))).toBe(1);
    expect(store.hitsOf(`rl:test:acct:${A1}`)).toBe(0);
  });
});
