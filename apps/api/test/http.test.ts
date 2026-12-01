import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cookieFrom, createHarness, NOW, PUBLIC_ORIGIN, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
beforeEach(() => h.reset());
afterAll(() => h.close());

describe('origin check', () => {
  it('rejects a POST without an Origin header', async () => {
    const res = await request(h.app).post('/api/auth/signout').expect(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  it('rejects a POST from another origin', async () => {
    await request(h.app).post('/api/auth/signout').set('Origin', 'https://evil.example').expect(403);
  });

  it('accepts a POST from the web app', async () => {
    await request(h.app).post('/api/auth/signout').set('Origin', PUBLIC_ORIGIN).expect(204);
  });
});

describe('rate limits', () => {
  it('allows 20 sign-in starts a minute per IP, then 429', async () => {
    for (let i = 0; i < 20; i++) await request(h.app).get('/api/auth/microsoft/start').expect(302);
    const res = await request(h.app).get('/api/auth/microsoft/start').expect(429);
    expect(res.body.error.code).toBe('rate_limited');
    expect(res.headers['retry-after']).toBe('60');
  });

  it('limits the callback too', async () => {
    for (let i = 0; i < 20; i++) await request(h.app).get('/api/auth/microsoft/callback').expect(302);
    await request(h.app).get('/api/auth/microsoft/callback').expect(429);
  });
});

describe('rate limit windows (identity.rate_limits)', () => {
  const window = async () =>
    (await h.ownerPool.query<{ key: string; hits: number; window_ends: Date }>('SELECT key, hits, window_ends FROM identity.rate_limits'))
      .rows;

  it('the first request starts a 60-second window; later ones count without extending it', async () => {
    await request(h.app).get('/api/auth/microsoft/start').expect(302);
    const [first] = await window();
    expect(first!.key).toMatch(/^rl:auth_start:ip:[0-9a-f]{64}$/);
    expect(first!.window_ends).toEqual(new Date(NOW.getTime() + 60_000));

    h.clock.advance(30_000);
    await request(h.app).get('/api/auth/microsoft/start').expect(302);
    expect(await window()).toEqual([{ ...first, hits: 2 }]);
  });

  it('a full window lets requests through again once it has ended', async () => {
    for (let i = 0; i < 20; i++) await request(h.app).get('/api/auth/microsoft/start').expect(302);
    await request(h.app).get('/api/auth/microsoft/start').expect(429);
    h.clock.advance(60_000);
    await request(h.app).get('/api/auth/microsoft/start').expect(302);
    expect((await window())[0]!.hits).toBe(1);
  });
});

describe('auth responses are never cached', () => {
  it('sets Cache-Control: no-store on every /auth response', async () => {
    const responses = [
      await request(h.app).get('/api/auth/microsoft/start'),
      await request(h.app).get('/api/auth/microsoft/callback'),
      await request(h.app).get('/api/auth/session'),
      await request(h.app).post('/api/auth/confirm').set('Origin', PUBLIC_ORIGIN).send({ fullName: 'X' }),
      await request(h.app).post('/api/auth/signout').set('Origin', PUBLIC_ORIGIN),
      await request(h.app).post('/api/auth/signout-all').set('Origin', PUBLIC_ORIGIN),
      await request(h.app).get('/api/auth/nope'),
    ];
    for (const res of responses) expect(res.headers['cache-control']).toBe('no-store');
  });

  it('including a rate-limited one', async () => {
    for (let i = 0; i < 20; i++) await request(h.app).get('/api/auth/microsoft/start').expect(302);
    const res = await request(h.app).get('/api/auth/microsoft/start').expect(429);
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('Microsoft not configured', () => {
  it('start answers 503 unavailable (no secret: run in AUTH_MODE=dev instead)', async () => {
    const bare = await createHarness({ microsoft: false });
    try {
      const res = await request(bare.app).get('/api/auth/microsoft/start').expect(503);
      expect(res.body).toEqual({ error: { code: 'unavailable', message: expect.any(String) } });
      expect(res.headers['cache-control']).toBe('no-store');
      expect(cookieFrom(res, 'circle_oauth')).toBeUndefined();
      // Everything else still works.
      expect((await request(bare.app).get('/api/auth/session')).body).toEqual({ status: 'signed_out' });
    } finally {
      await bare.close();
    }
  });
});

describe('app basics', () => {
  it('unknown routes are a JSON 404', async () => {
    const res = await request(h.app).get('/nope').expect(404);
    expect(res.body).toEqual({ error: { code: 'not_found', message: 'Not found.' } });
  });

  it('request logs carry the full path, never the query string', async () => {
    await request(h.app).get('/api/auth/session?code=secret-code');
    const line = h.logLines.map((l) => JSON.parse(l)).find((l) => l.msg === 'request');
    expect(line).toMatchObject({ method: 'GET', path: '/api/auth/session', status: 200 });
    expect(h.logLines.join('')).not.toContain('secret-code');
  });

  it('health is open', async () => {
    expect((await request(h.app).get('/api/health').expect(200)).body).toEqual({ ok: true });
  });

  it('sends no CORS headers: the browser reaches the API on one origin (the Vite proxy in dev)', async () => {
    const res = await request(h.app).get('/api/auth/session').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('the origin check covers every module, not just auth', async () => {
    const res = await request(h.app).post('/api/market/listings').set('Origin', 'https://evil.example').send({});
    expect(res.status).toBe(403);
  });

  it('rejects bodies over 10kb', async () => {
    const res = await request(h.app)
      .post('/api/auth/confirm')
      .set('Origin', PUBLIC_ORIGIN)
      .send({ fullName: 'x'.repeat(11_000) })
      .expect(413);
    expect(res.body.error.code).toBe('too_large');
  });
});
