import { Router } from 'express';
import { z } from 'zod';
import { rateLimit, type RateLimitStore } from '../../http/rateLimit';
import type { FeedService } from './service';
import { SHARE_CACHE_CONTROL, sharePage } from './sharePreview';

/** Shared post links live at `/p/<id>`, outside `/api` (CloudFront sends `/p/*` to the API). */
export const SHARE_BASE_PATH = '/p';
/** Per IP: plenty for chat apps' crawlers (CloudFront caches each page 5 minutes anyway). */
export const SHARE_PREVIEW_LIMIT = { name: 'share-preview', max: 120, windowSec: 60 } as const;

const postId = z.uuid();

/**
 * `GET /p/:postId`: public (no sign-in), the link preview page (sharePreview.ts). Always 200 with
 * HTML: a bad, unknown or removed id gets the generic card, so the page never reveals whether a
 * post existed. Mounted outside `/api`.
 */
export function shareRouter(feed: Pick<FeedService, 'preview'>, rateLimits: RateLimitStore, publicOrigin: string): Router {
  const router = Router();
  router.get('/:postId', rateLimit(rateLimits, SHARE_PREVIEW_LIMIT), async (req, res) => {
    const parsed = postId.safeParse(req.params.postId);
    const id = parsed.success ? parsed.data : null;
    const preview = id ? await feed.preview(id) : null;
    const page = sharePage({ origin: publicOrigin, postId: id, preview });
    res
      .status(200)
      .set({
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': SHARE_CACHE_CONTROL,
        'Content-Security-Policy': page.csp,
      })
      .send(page.html);
  });
  return router;
}
