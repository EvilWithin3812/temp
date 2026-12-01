import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { systemClock } from '../../clock';
import { createMemoryExpiringStores, createMemoryRepositories, createServices } from '../../container';
import { createLogger } from '../../log';
import { createMediaStorage } from './storage';

const ID = '3f1c2a4e-8b7d-4c6e-9a1b-2d3e4f5a6b7c';

describe('media storage', () => {
  it('is S3 with MEDIA_BUCKET (no local routes), a local folder without', async () => {
    expect(createMediaStorage({ MEDIA_BUCKET: 'circle-media', MEDIA_DIR: undefined }, systemClock).local).toBeNull();

    const dir = mkdtempSync(path.join(tmpdir(), 'circle-media-'));
    try {
      const { objects, local } = createMediaStorage({ MEDIA_BUCKET: undefined, MEDIA_DIR: dir }, systemClock);
      expect(local).toBe(objects);
      await objects.put(`media/${ID}.jpg`, Buffer.from([0xff, 0xd8]), { contentType: 'image/jpeg', cacheControl: 'x' });
      expect(await local!.readPublic(ID, 'photo')).toEqual(Buffer.from([0xff, 0xd8]));
      await objects.delete(`media/${ID}.jpg`);
      await objects.delete(`media/${ID}.jpg`); // idempotent
      expect(await objects.get(`media/${ID}.jpg`)).toBeNull();
      await expect(objects.get('../secrets.jpg')).rejects.toThrow('Not a media key');
      // Videos: .mp4 keys, copied inside the store.
      await objects.put(`uploads/${ID}.mp4`, Buffer.from('ftyp'), { contentType: 'video/mp4', cacheControl: 'x' });
      await objects.copy(`uploads/${ID}.mp4`, `media/${ID}.mp4`, { contentType: 'video/mp4', cacheControl: 'x' });
      expect(await local!.readPublic(ID, 'video')).toEqual(Buffer.from('ftyp'));
      expect(await objects.get(`uploads/${ID}.mp4`)).toEqual(Buffer.from('ftyp')); // copy keeps the source
      await expect(objects.get(`media/${ID}.mov`)).rejects.toThrow('Not a media key');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('without a local store (S3, production), the app has no upload route and no /media files', async () => {
    const stores = createMemoryExpiringStores(systemClock);
    const config = { PUBLIC_ORIGIN: 'http://localhost:5173', AUTH_MODE: 'dev' } as const;
    const log = createLogger('silent');
    const { objects } = createMediaStorage({ MEDIA_BUCKET: 'circle-media', MEDIA_DIR: undefined }, systemClock);
    const services = createServices({ repos: createMemoryRepositories(), stores, microsoft: null, config, objects, log, now: systemClock });
    const app = createApp({ config, services, rateLimits: stores.rateLimits, log });

    const upload = await request(app)
      .put(`/api/media/local-upload/${ID}?token=abc`)
      .set('Origin', config.PUBLIC_ORIGIN)
      .set('Content-Type', 'image/jpeg')
      .send(Buffer.from([0xff, 0xd8]));
    expect(upload.status).toBe(401); // falls through to the signed-in media routes
    expect((await request(app).get(`/media/${ID}.jpg`)).status).toBe(404);
  });
});
