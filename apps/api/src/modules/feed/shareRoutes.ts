import { Router } from 'express';
import { z } from 'zod';
import { rateLimit, type RateLimitStore } from '../../http/rateLimit';
import type { FeedService } from './service';
import { flairLabel } from '@circle/shared';
import { drawCard } from '../../http/shareCard';
import { cardText, FLAIR_CARD_COLOURS, LOGO_CARD_PATH, SHARE_CACHE_CONTROL, sharePage } from './sharePreview';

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
  /**
   * `GET /p/:postId/card.png`: the post drawn as a picture (decision 42): its flair chip and text,
   * never the author. Cached like the page (5 minutes), so a removed post's card is gone soon after.
   * Anything that can't be drawn (removed, unknown, a photo post, another script) goes to the logo card.
   */
  router.get('/:postId/card.png', rateLimit(rateLimits, SHARE_PREVIEW_LIMIT), async (req, res) => {
    const parsed = postId.safeParse(req.params.postId);
    const preview = parsed.success ? await feed.preview(parsed.data) : null;
    const text = preview && !preview.imageUrl ? cardText(preview.text) : null;
    if (!preview || text === null) {
      res.redirect(302, LOGO_CARD_PATH);
      return;
    }
    const png = await drawCard({ chip: flairLabel(preview.flair), colours: FLAIR_CARD_COLOURS[preview.flair], text });
    res.status(200).set({ 'Content-Type': 'image/png', 'Cache-Control': SHARE_CACHE_CONTROL }).send(png);
  });
  return router;
}
