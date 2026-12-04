import { createHash } from 'node:crypto';
import { flairLabel } from '@circle/shared';
import type { PostPreview } from './types';

/**
 * The page behind a shared post link (`/p/<id>`): Open Graph tags for WhatsApp, Telegram and
 * iMessage previews, and a redirect into the app (`/post/<id>`, sign-in still required) for people.
 * Pure: the route (shareRoutes.ts) looks the post up and sends what this builds.
 *
 * Privacy (docs/PRODUCT.md → Privacy): it only ever gets a `PostPreview` (flair, text, one image),
 * so nothing about the author, no counts, votes or replies can reach the page. A removed, unknown
 * or invalid id gets the same generic card, so the page never tells whether an id existed.
 */

export const SITE_NAME = 'Bennett Cirxle';
/** Characters of post text in the description (before the "…"). */
export const PREVIEW_TEXT_MAX = 100;
/** Crawlers and CloudFront may keep a preview 5 minutes, so a removed post's card is gone soon after. */
export const SHARE_CACHE_CONTROL = 'public, max-age=300';
export const GONE_DESCRIPTION = 'This post is no longer available.';
/** The logo card (apps/web/public/og-card.png, 1200 × 630), served by the website. */
export const LOGO_CARD_PATH = '/og-card.png';

export interface SharePageInput {
  /** PUBLIC_ORIGIN: every URL in the tags is absolute on it. */
  origin: string;
  /** A validated uuid, or null when the link's id isn't one. */
  postId: string | null;
  /** Null for a removed or unknown post (and an invalid id): the generic card. */
  preview: PostPreview | null;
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

/**
 * Whitespace collapsed; longer than `max` characters → cut at the last word boundary (dropping a
 * trailing `.,;:`), with "…".
 * Counts code points, so an emoji is never split.
 */
export function excerpt(text: string, max = PREVIEW_TEXT_MAX): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const chars = Array.from(flat);
  if (chars.length <= max) return flat;
  const head = chars.slice(0, max).join('');
  // A word ending exactly at the limit stays; otherwise drop the partial word (unless it's the only one).
  const space = chars[max] === ' ' ? head.length : head.lastIndexOf(' ');
  const cut = space > 0 ? head.slice(0, space) : head;
  return `${cut.replace(/[\s.,;:]+$/, '')}…`;
}

export function sharePage({ origin, postId, preview }: SharePageInput): SharePage {
  const abs = (path: string) => new URL(path, origin).href;
  const target = postId ? `/post/${postId}` : '/';
  const title = preview ? `${flairLabel(preview.flair)} · ${SITE_NAME}` : SITE_NAME;
  const description = preview ? excerpt(preview.text) : GONE_DESCRIPTION;
  const image = preview?.imageUrl ?? LOGO_CARD_PATH;
  const card = preview?.imageUrl ? 'summary_large_image' : 'summary';
  const url = abs(postId ? `/p/${postId}` : '/');

  const e = escapeHtml;
  // JSON.stringify quotes the path; `<` can't occur (a uuid or "/"), escaped anyway for safety.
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
<meta property="og:url" content="${e(url)}">
<meta property="og:image" content="${e(abs(image))}">
<meta name="twitter:card" content="${card}">
<script>${script}</script>
</head>
<body>
<p><a href="${e(target)}">Open this post in Cirxle</a></p>
</body>
</html>
`;
  const hash = createHash('sha256').update(script).digest('base64');
  const csp = `default-src 'none'; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
  return { html, csp };
}
