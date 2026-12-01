import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createHarness } from '../testing/harness';
import { clientIp, viewerIp } from './cloudFront';

const SECRET = 'from-cloudfront';

describe('cloudFrontOnly (production behind CloudFront)', () => {
  it('refuses requests without the secret header, or with a wrong one', async () => {
    const h = await createHarness({ originVerifySecret: SECRET });
    for (const header of [undefined, 'wrong', `${SECRET}x`, '']) {
      const req = request(h.app).get('/api/health');
      const res = header === undefined ? await req : await req.set('x-origin-verify', header);
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: { code: 'forbidden', message: 'Not allowed.' } });
    }
  });

  it('lets CloudFront in', async () => {
    const h = await createHarness({ originVerifySecret: SECRET });
    const res = await request(h.app).get('/api/health').set('x-origin-verify', SECRET);
    expect(res.status).toBe(200);
  });

  it('is off on localhost (no secret configured)', async () => {
    const h = await createHarness();
    expect((await request(h.app).get('/api/health')).status).toBe(200);
  });

  it("uses CloudFront's viewer address as the client IP", async () => {
    const app = express();
    const { cloudFrontOnly } = await import('./cloudFront');
    app.use(cloudFrontOnly(SECRET));
    app.get('/ip', (req, res) => {
      res.json({ ip: clientIp(req, res) });
    });
    const res = await request(app).get('/ip').set('x-origin-verify', SECRET).set('cloudfront-viewer-address', '198.51.100.10:46532');
    expect(res.body).toEqual({ ip: '198.51.100.10' });
  });
});

describe('viewerIp', () => {
  it('drops the port from IPv4 and IPv6 addresses', () => {
    expect(viewerIp('198.51.100.10:46532')).toBe('198.51.100.10');
    expect(viewerIp('2001:db8::1:46532')).toBe('2001:db8::1');
    expect(viewerIp('[2001:db8::1]:46532')).toBe('2001:db8::1');
    expect(viewerIp(undefined)).toBeNull();
    expect(viewerIp('nonsense')).toBeNull();
  });
});
