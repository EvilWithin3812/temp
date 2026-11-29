import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, WEB_ORIGIN, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
beforeEach(() => h.reset());
afterAll(() => h.close());

describe('origin check', () => {
  it('rejects a POST without an Origin header', async () => {
    const res = await request(h.app).post('/auth/signout').expect(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  it('rejects a POST from another origin', async () => {
    await request(h.app).post('/auth/signout').set('Origin', 'https://evil.example').expect(403);
  });

  it('accepts a POST from the web app', async () => {
    await request(h.app).post('/auth/signout').set('Origin', WEB_ORIGIN).expect(204);
  });
});

describe('rate limits', () => {
  it('allows 20 sign-in starts a minute per IP, then 429', async () => {
    for (let i = 0; i < 20; i++) await request(h.app).get('/auth/microsoft/start').expect(302);
    const res = await request(h.app).get('/auth/microsoft/start').expect(429);
    expect(res.body.error.code).toBe('rate_limited');
    expect(res.headers['retry-after']).toBe('60');
  });

  it('limits the callback too', async () => {
    for (let i = 0; i < 20; i++) await request(h.app).get('/auth/microsoft/callback').expect(302);
    await request(h.app).get('/auth/microsoft/callback').expect(429);
  });
});

describe('rate limit keys always expire', () => {
  it('a counter left without a TTL (crash between INCR and EXPIRE) gets one on the next request', async () => {
    await request(h.app).get('/auth/microsoft/start').expect(302);
    const [key] = await h.redis.keys('rl:auth_start:*');
    await h.redis.persist(key!);
    expect(await h.redis.ttl(key!)).toBe(-1);

    await request(h.app).get('/auth/microsoft/start').expect(302);
    expect(await h.redis.get(key!)).toBe('2');
    const ttl = await h.redis.ttl(key!);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60);
  });

  it('later requests in the window do not extend it', async () => {
    await request(h.app).get('/auth/microsoft/start').expect(302);
    const [key] = await h.redis.keys('rl:auth_start:*');
    await h.redis.expire(key!, 5);
    await request(h.app).get('/auth/microsoft/start').expect(302);
    expect(await h.redis.ttl(key!)).toBeLessThanOrEqual(5);
  });
});

describe('auth responses are never cached', () => {
  it('sets Cache-Control: no-store on every /auth response', async () => {
    const responses = [
      await request(h.app).get('/auth/microsoft/start'),
      await request(h.app).get('/auth/microsoft/callback'),
      await request(h.app).get('/auth/session'),
      await request(h.app).post('/auth/confirm').set('Origin', WEB_ORIGIN).send({ fullName: 'X' }),
      await request(h.app).post('/auth/signout').set('Origin', WEB_ORIGIN),
      await request(h.app).post('/auth/signout-all').set('Origin', WEB_ORIGIN),
      await request(h.app).get('/auth/nope'),
    ];
    for (const res of responses) expect(res.headers['cache-control']).toBe('no-store');
  });

  it('including a rate-limited one', async () => {
    for (let i = 0; i < 20; i++) await request(h.app).get('/auth/microsoft/start').expect(302);
    const res = await request(h.app).get('/auth/microsoft/start').expect(429);
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('app basics', () => {
  it('unknown routes are a JSON 404', async () => {
    const res = await request(h.app).get('/nope').expect(404);
    expect(res.body).toEqual({ error: { code: 'not_found', message: 'Not found.' } });
  });

  it('CORS allows only the web app, with credentials', async () => {
    const res = await request(h.app).get('/auth/session').set('Origin', WEB_ORIGIN);
    expect(res.headers['access-control-allow-origin']).toBe(WEB_ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    const other = await request(h.app).get('/auth/session').set('Origin', 'https://evil.example');
    expect(other.headers['access-control-allow-origin']).not.toBe('https://evil.example');
  });

  it('rejects bodies over 10kb', async () => {
    const res = await request(h.app)
      .post('/auth/confirm')
      .set('Origin', WEB_ORIGIN)
      .send({ fullName: 'x'.repeat(11_000) })
      .expect(413);
    expect(res.body.error.code).toBe('too_large');
  });
});
