import { createHash } from 'node:crypto';
import type { ChipColours } from './shareCard';

/**
 * The page behind every shared link (`/p/<id>` posts, `/s/<kind>/<id>` rides, games, listings and
 * Lost & Found; docs/TECH.md decisions 28, 42, 43): Open Graph tags for WhatsApp, Telegram and
 * iMessage previews, and a redirect into the app (sign-in still required) for people. Pure: the
 * routes look things up and pass only what may be shown, never a person.
 */

export const SITE_NAME = 'Bennett Cirxle';
/** Crawlers and CloudFront may keep a preview 5 minutes, so something removed is gone soon after. */
export const SHARE_CACHE_CONTROL = 'public, max-age=300';
/** The logo card (apps/web/public/og-card.png, 1200 × 630), served by the website. */
export const LOGO_CARD_PATH = '/og-card.png';
/** Per IP: plenty for chat apps' crawlers (CloudFront caches each page 5 minutes anyway). */
export const SHARE_PREVIEW_LIMIT = { name: 'share-preview', max: 120, windowSec: 60 } as const;

/**
 * What a module lets a shared link show about one of its things (a ride, game, listing, item).
 * Never a name, enrollment number or id of a person. Null from a module = "no longer available".
 */
export interface LinkPreview {
  /** The bold line, e.g. "Cab to IGI Airport, T3". */
  title: string;
  /** The line under it, e.g. "Sat 6 Dec, 5:30 pm · 2 seats left". */
  description: string;
  /** A photo to show (a listing's), or null to draw `card`. */
  imageUrl: string | null;
  /** What the drawn card says (shareCard.ts) when there's no photo. */
  card: { chip: string; text: string; colours: ChipColours };
}

export interface SharePageInput {
  /** PUBLIC_ORIGIN: every URL in the tags is absolute on it. */
  origin: string;
  /** The shared link itself (`/p/<id>`, `/s/ride/<id>`), or `/` for an invalid one. */
  linkPath: string;
  /** Where people go in the app (`/post/<id>`, `/rides/<id>`, …). */
  target: string;
  title: string;
  description: string;
  /** A path or URL; the logo card makes a small preview, anything else a large one. */
  image: string;
  /** "Open this post in Cirxle". */
  openLabel: string;
}

export interface SharePage {
  html: string;
  /** Content-Security-Policy for this page: nothing loads, and only its own redirect script runs. */
  csp: string;
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

/** `?v=` for a drawn card: changes with what it says, so a cached card never shows other words. */
export const cardVersion = (...parts: string[]): string => createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 12);

export function renderSharePage({ origin, linkPath, target, title, description, image, openLabel }: SharePageInput): SharePage {
  const abs = (path: string) => new URL(path, origin).href;
  const card = image === LOGO_CARD_PATH ? 'summary' : 'summary_large_image';
  const e = escapeHtml;
  // JSON.stringify quotes the path; `<` can't occur (app paths of uuids), escaped anyway for safety.
  const script = `location.replace(${JSON.stringify(target).replace(/</g, '\\u003c')})`;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${e(title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta property="og:site_name" content="${e(SITE_NAME)}">
<meta property="og:type" content="article">
<meta property="og:title" content="${e(title)}">
<meta property="og:description" content="${e(description)}">
<meta property="og:url" content="${e(abs(linkPath))}">
<meta property="og:image" content="${e(abs(image))}">
<meta name="twitter:card" content="${card}">
<script>${script}</script>
</head>
<body>
<p><a href="${e(target)}">${e(openLabel)}</a></p>
</body>
</html>
`;
  const hash = createHash('sha256').update(script).digest('base64');
  const csp = `default-src 'none'; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
  return { html, csp };
}
