import { excerpt, flairLabel, SHARE_EXCERPT_MAX, type FlairId } from '@circle/shared';
import { canDraw, forCard, type ChipColours } from '../../http/shareCard';
import { cardVersion, LOGO_CARD_PATH, renderSharePage, SITE_NAME, type SharePage } from '../../http/sharePage';

export { escapeHtml, LOGO_CARD_PATH, SHARE_CACHE_CONTROL, SITE_NAME } from '../../http/sharePage';

export { excerpt };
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

/** Characters of post text in the description (before the "…"). */
export const PREVIEW_TEXT_MAX = SHARE_EXCERPT_MAX;
export const GONE_DESCRIPTION = 'This post is no longer available.';

export interface SharePageInput {
  /** PUBLIC_ORIGIN: every URL in the tags is absolute on it. */
  origin: string;
  /** A validated uuid, or null when the link's id isn't one. */
  postId: string | null;
  /** Null for a removed or unknown post (and an invalid id): the generic card. */
  preview: PostPreview | null;
}




/** The chip colours on a post's card, by flair (light fill, dark text; the app's palette). */
export const FLAIR_CARD_COLOURS: Readonly<Record<FlairId, ChipColours>> = {
  question: { fill: '#B5D4F4', text: '#0C447C' },
  discussion: { fill: '#9FE1CB', text: '#085041' },
  rant: { fill: '#F7C1C1', text: '#791F1F' },
  confession: { fill: '#CECBF6', text: '#3C3489' },
  meme: { fill: '#FAC775', text: '#633806' },
  help: { fill: '#C0DD97', text: '#27500A' },
  event: { fill: '#F4C0D1', text: '#72243E' },
  academics: { fill: '#B5D4F4', text: '#042C53' },
  hostel: { fill: '#F5C4B3', text: '#712B13' },
  food: { fill: '#FAC775', text: '#412402' },
  other: { fill: '#D3D1C7', text: '#444441' },
};

/** The post as it goes on its card: emoji removed; null if the card's font can't draw it (another script). */
export function cardText(postText: string): string | null {
  const text = forCard(postText);
  return text.length > 0 && canDraw(text) ? text : null;
}

/**
 * Where a text post's card is (`/p/<id>/card.png?v=…`), or null when it can't be drawn. `v` changes
 * with the text, so a cached card is never shown for different words.
 */
export function postCardPath(postId: string, postText: string): string | null {
  const text = cardText(postText);
  if (text === null) return null;
  return `/p/${postId}/card.png?v=${cardVersion(text)}`;
}

export function sharePage({ origin, postId, preview }: SharePageInput): SharePage {
  const target = postId ? `/post/${postId}` : '/';
  const title = preview ? `${flairLabel(preview.flair)} · ${SITE_NAME}` : SITE_NAME;
  const description = preview ? excerpt(preview.text) : GONE_DESCRIPTION;
  // The post's photo, else the post drawn as a card (decision 42), else the logo card.
  const drawn = postId && preview && !preview.imageUrl ? postCardPath(postId, preview.text) : null;
  const image = preview?.imageUrl ?? drawn ?? LOGO_CARD_PATH;
  return renderSharePage({
    origin,
    linkPath: postId ? `/p/${postId}` : '/',
    target,
    title,
    description,
    image,
    openLabel: 'Open this post in Cirxle',
  });
}
