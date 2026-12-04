import { useCallback } from 'react';
import { shareMessage } from '@circle/shared';
import { useToast } from '../../ui';

/**
 * Sharing a feed post: the phone's share sheet with a short line (`On Cirxle: "…"`, decision 41) and
 * the post's link (`/p/<id>`), whose page gives chat apps a preview (flair, text, image; never the
 * author) and sends people to `/post/<id>`. Without a share sheet (most desktops), the line and the
 * link are copied instead.
 */

/** What happened, for the toast: nothing to say after sharing or cancelling. */
export type ShareOutcome = 'shared' | 'cancelled' | 'copied' | 'failed';

/** The link that gets shared. */
export function sharePostUrl(postId: string, origin = window.location.origin): string {
  return `${origin}/p/${encodeURIComponent(postId)}`;
}

const isAbort = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';

/** What a share needs from a post: its id and text (never the author). */
export interface SharedPost {
  id: string;
  text: string;
}

export async function sharePost(post: SharedPost): Promise<ShareOutcome> {
  const url = sharePostUrl(post.id);
  const text = shareMessage(post.text);
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ text, url });
      return 'shared';
    } catch (err) {
      // Cancelled by the person: say nothing. Any other refusal falls back to copying.
      if (isAbort(err)) return 'cancelled';
    }
  }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/** `share(post)`: shares or copies the line and link, and toasts when it was copied or couldn't be. */
export function useSharePost(): (post: SharedPost) => Promise<void> {
  const toast = useToast();
  return useCallback(
    async (post: SharedPost) => {
      const outcome = await sharePost(post);
      if (outcome === 'copied') toast('Link copied');
      else if (outcome === 'failed') toast("Couldn't copy the link");
    },
    [toast],
  );
}
