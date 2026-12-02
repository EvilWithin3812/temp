import express, { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  createUploadInput,
  PHOTO_MAX_BYTES,
  PHOTOS_PER_DAY,
  VIDEO_MAX_BYTES,
  VIDEOS_PER_DAY,
  type CreateUploadInput,
} from '@circle/shared';
import { AppError } from '../../http/errors';
import { idOf, idParams } from '../../http/params';
import { accountRateLimit, type RateLimitStore } from '../../http/rateLimit';
import { validate } from '../../http/validate';
import { viewerOf } from '../auth';
import type { DevObjectStore } from './devObjectStore';
import { CONTENT_TYPES, EXTENSION_PATTERN, kindOfExtension, UUID_PATTERN } from './keys';
import { MEDIA_CACHE_CONTROL, type MediaService } from './service';

const DAY_SEC = 24 * 60 * 60;

/**
 * Mounted at `/api/media`. Signed in; asking for an upload link counts against the daily limit of
 * its kind (photos and videos are counted apart).
 */
export function mediaRouter(media: MediaService, requireUser: RequestHandler, rateLimits: RateLimitStore): Router {
  const router = Router();
  router.use(requireUser);
  const limits = {
    photo: accountRateLimit(rateLimits, { name: 'media-photo', max: PHOTOS_PER_DAY, windowSec: DAY_SEC }),
    video: accountRateLimit(rateLimits, { name: 'media-video', max: VIDEOS_PER_DAY, windowSec: DAY_SEC }),
  };
  const limitByKind: RequestHandler = (req, res, next) => limits[(req.body as CreateUploadInput).kind](req, res, next);

  router.post('/uploads', validate({ body: createUploadInput }), limitByKind, async (req, res) => {
    res.status(201).json(await media.createUpload(viewerOf(req), req.body as CreateUploadInput));
  });

  router.post('/:id/complete', validate({ params: idParams }), async (req, res) => {
    res.json(await media.complete(viewerOf(req), idOf(req)));
  });

  return router;
}

const uploadQuery = z.object({ token: z.string().min(1).max(100) });

/**
 * Dev only (no MEDIA_BUCKET; never mounted in production): mounted at `/api/media/local-upload`,
 * before `mediaRouter`. Stands in for S3's presigned PUT: the one-time token is the only guard,
 * as on S3, so no sign-in. Reads any body type so a wrong one gets a clear 400.
 */
export function localUploadRouter(store: DevObjectStore): Router {
  const router = Router();
  const body = express.raw({ type: () => true, limit: Math.max(PHOTO_MAX_BYTES, VIDEO_MAX_BYTES) });

  router.put('/:id', validate({ params: idParams, query: uploadQuery }), body, async (req, res) => {
    const { token } = req.query as unknown as z.infer<typeof uploadQuery>;
    const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    await store.acceptUpload(idOf(req), token, req.get('content-type'), data);
    res.status(200).end();
  });

  return router;
}

const FILE = new RegExp(`^(${UUID_PATTERN})\\.(${EXTENSION_PATTERN})$`);

/**
 * Dev only: mounted at `/media` (outside `/api`), serving the checked copies from the local store,
 * so `/media/<id>.jpg` and `/media/<id>.mp4` work on localhost as they do through CloudFront.
 * Public, like on AWS. Answers a single byte range (206), so `<video>` can seek; several ranges
 * get the whole file, which HTTP allows.
 */
export function localMediaFiles(store: DevObjectStore): Router {
  const router = Router();
  router.get('/:file', async (req, res) => {
    const [, mediaId, ext] = FILE.exec(req.params.file) ?? [];
    const kind = ext ? kindOfExtension(ext) : null;
    const file = mediaId && kind ? await store.readPublic(mediaId, kind) : null;
    if (!file || !kind) throw new AppError('not_found', 'Not found');
    res.set({ 'Content-Type': CONTENT_TYPES[kind], 'Cache-Control': MEDIA_CACHE_CONTROL, 'Accept-Ranges': 'bytes' });

    const ranges = req.range(file.length);
    if (ranges === -1) {
      res.status(416).set('Content-Range', `bytes */${file.length}`).end();
      return;
    }
    if (Array.isArray(ranges) && ranges.type === 'bytes' && ranges.length === 1) {
      const { start, end } = ranges[0]!;
      res.status(206).set('Content-Range', `bytes ${start}-${end}/${file.length}`).send(file.subarray(start, end + 1));
      return;
    }
    res.send(file);
  });
  return router;
}
