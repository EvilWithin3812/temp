import { useCallback } from 'react';
import { shareMessage } from '@circle/shared';
import { shareLink, useShareLink, type ShareOutcome } from '../share/shareLink';

/**
 * Sharing a feed post: the phone's share sheet with a short line (`On Cirxle: "…"`, decision 41) and
 * the post's link (`/p/<id>`), whose page gives chat apps a preview (flair, text, image; never the
 * author) and sends people to `/post/<id>`. Without a share sheet (most desktops), the line and the
 * link are copied instead (`features/share/shareLink.ts`).
 */

export type { ShareOutcome };

/** The link that gets shared. */
export function sharePostUrl(postId: string, origin = window.location.origin): string {
  return `${origin}/p/${encodeURIComponent(postId)}`;
}

/** What a share needs from a post: its id and text (never the author). */
export interface SharedPost {
  id: string;
  text: string;
}

const postTarget = (post: SharedPost) => ({ text: shareMessage(post.text), url: sharePostUrl(post.id) });

export function sharePost(post: SharedPost): Promise<ShareOutcome> {
  return shareLink(postTarget(post));
}

/** `share(post)`: shares or copies the line and link, and toasts when it was copied or couldn't be. */
export function useSharePost(): (post: SharedPost) => Promise<void> {
  const share = useShareLink();
  return useCallback((post: SharedPost) => share(postTarget(post)), [share]);
}
