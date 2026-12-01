import { describe, expect, it } from 'vitest';
import { createHarness, KABIR } from '../../testing/harness';

/** The dev login (AUTH_MODE=dev + X-Dev-User) on in-memory repositories. Sessions: test/devAuth.test.ts. */
const PROTECTED: Array<['get' | 'post', string]> = [
  ['get', '/api/market/listings'],
  ['post', '/api/market/listings'],
  ['post', '/api/market/listings/00000000-0000-4000-8000-000000000000/sold'],
  ['post', '/api/market/listings/00000000-0000-4000-8000-000000000000/conversation'],
  ['get', '/api/messages'],
  ['get', '/api/messages/00000000-0000-4000-8000-000000000000'],
  ['get', '/api/messages/00000000-0000-4000-8000-000000000000/messages'],
  ['post', '/api/messages/00000000-0000-4000-8000-000000000000/messages'],
  ['get', '/api/sports/matches'],
  ['post', '/api/sports/matches'],
  ['post', '/api/sports/matches/00000000-0000-4000-8000-000000000000/requests'],
  ['post', '/api/sports/matches/00000000-0000-4000-8000-000000000000/conversation'],
  ['post', '/api/sports/requests/00000000-0000-4000-8000-000000000000/accept'],
  ['post', '/api/sports/requests/00000000-0000-4000-8000-000000000000/decline'],
  ['post', '/api/sports/requests/00000000-0000-4000-8000-000000000000/withdraw'],
  ['get', '/api/sports/mine'],
];

describe('dev login', () => {
  it.each(PROTECTED)('%s %s → 401 without X-Dev-User', async (method, path) => {
    const h = await createHarness();
    const res = method === 'get' ? await h.get(path) : await h.post(path, undefined, {});
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: { code: 'unauthorized', message: expect.any(String) } });
  });

  it('401 for an unknown enrollment', async () => {
    const h = await createHarness();
    const res = await h.get('/api/market/listings', 'E99XXXU9999');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('unauthorized');
  });

  it('accepts a seeded enrollment (case-insensitive)', async () => {
    const h = await createHarness();
    expect((await h.get('/api/market/listings', KABIR)).status).toBe(200);
    expect((await h.get('/api/market/listings', KABIR.toLowerCase())).status).toBe(200);
  });

  it('ignores X-Dev-User when AUTH_MODE=off, and hides the dev routes', async () => {
    const h = await createHarness({ authMode: 'off' });
    expect((await h.get('/api/market/listings', KABIR)).status).toBe(401);
    expect((await h.get('/api/dev/accounts')).status).toBe(404);
    expect((await h.get('/api/health')).body).toEqual({ ok: true });
  });

  it('lists dev accounts as { enrollment, name } (first name only) in dev mode', async () => {
    const h = await createHarness();
    const res = await h.get('/api/dev/accounts');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(6);
    expect(res.body[0]).toEqual({ enrollment: KABIR, name: 'Kabir' });
    expect(res.body).toContainEqual({ enrollment: 'E22CSEU0451', name: 'Aarav' });
  });

  it('health is open and unknown routes are 404 in the error shape', async () => {
    const h = await createHarness();
    expect((await h.get('/api/health')).body).toEqual({ ok: true });
    const res = await h.get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'not_found', message: 'Not found.' } });
  });
});
