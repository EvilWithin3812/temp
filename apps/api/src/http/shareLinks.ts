import { Router } from 'express';
import { z } from 'zod';
import { rateLimit, type RateLimitStore } from './rateLimit';
import { canDraw, drawCard, forCard } from './shareCard';
import {
  cardVersion,
  LOGO_CARD_PATH,
  renderSharePage,
  SHARE_CACHE_CONTROL,
  SHARE_PREVIEW_LIMIT,
  SITE_NAME,
  type LinkPreview,
} from './sharePage';

/** Shared links to rides, games, listings and Lost & Found live at `/s/<kind>/<id>` (CloudFront sends `/s/*` to the API). */
export const SHARE_LINKS_BASE_PATH = '/s';

export const SHARE_KINDS = ['ride', 'game', 'sell', 'lost'] as const;
export type ShareKind = (typeof SHARE_KINDS)[number];

/** Each kind's owning module answers what its link may show (null = no longer available). */
export type LinkPreviews = Record<ShareKind, (id: string) => Promise<LinkPreview | null>>;

/** Where people go in the app; a listing has no page of its own yet, so Buy & Sell. */
const TARGETS: Record<ShareKind, (id: string) => string> = {
  ride: (id) => `/rides/${id}`,
  game: (id) => `/games/${id}`,
  sell: () => '/explore/sell',
  lost: (id) => `/lost/${id}`,
};

const OPEN_LABELS: Record<ShareKind, string> = {
  ride: 'Open this ride in Cirxle',
  game: 'Open this game in Cirxle',
  sell: 'Open Buy & Sell in Cirxle',
  lost: 'Open this post in Cirxle',
};

const GONE = 'This is no longer available.';

const params = z.object({ kind: z.enum(SHARE_KINDS), id: z.uuid() });

/** The card's text as drawn, or null when the font can't draw it (the logo card instead). */
const cardTextOf = (p: LinkPreview): string | null => {
  const text = forCard(p.card.text);
  return text.length > 0 && canDraw(text) ? text : null;
};

/**
 * `GET /s/:kind/:id` (the preview page) and `GET /s/:kind/:id/card.png` (its picture), public, no
 * sign-in (docs/TECH.md decision 43). Always 200 for the page: a bad, unknown or no-longer-available
 * id gets the same plain card, so a link never tells whether something existed. The page shows only
 * what the owning module's `linkPreview` gives, never a person.
 */
export function shareLinksRouter(previews: LinkPreviews, rateLimits: RateLimitStore, publicOrigin: string): Router {
  const router = Router();
  const limit = rateLimit(rateLimits, { ...SHARE_PREVIEW_LIMIT, name: 'share-link-preview' });

  async function lookUp(raw: unknown): Promise<{ kind: ShareKind; id: string; preview: LinkPreview | null } | null> {
    const parsed = params.safeParse(raw);
    if (!parsed.success) return null;
    return { ...parsed.data, preview: await previews[parsed.data.kind](parsed.data.id) };
  }

  router.get('/:kind/:id', limit, async (req, res) => {
    const found = await lookUp(req.params);
    const p = found?.preview ?? null;
    const drawn = found && p && !p.imageUrl && cardTextOf(p) !== null
      ? `/s/${found.kind}/${found.id}/card.png?v=${cardVersion(p.card.chip, p.card.text)}`
      : null;
    const page = renderSharePage({
      origin: publicOrigin,
      linkPath: found ? `/s/${found.kind}/${found.id}` : '/',
      target: found ? TARGETS[found.kind](found.id) : '/',
      title: p ? `${p.title} · ${SITE_NAME}` : SITE_NAME,
      description: p ? p.description : GONE,
      image: p?.imageUrl ?? drawn ?? LOGO_CARD_PATH,
      openLabel: found ? OPEN_LABELS[found.kind] : 'Open Cirxle',
    });
    res
      .status(200)
      .set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': SHARE_CACHE_CONTROL, 'Content-Security-Policy': page.csp })
      .send(page.html);
  });

  router.get('/:kind/:id/card.png', limit, async (req, res) => {
    const found = await lookUp(req.params);
    const p = found?.preview ?? null;
    const text = p ? cardTextOf(p) : null;
    if (!p || text === null) {
      res.redirect(302, LOGO_CARD_PATH);
      return;
    }
    const png = await drawCard({ chip: p.card.chip, colours: p.card.colours, text });
    res.status(200).set({ 'Content-Type': 'image/png', 'Cache-Control': SHARE_CACHE_CONTROL }).send(png);
  });

  return router;
}
