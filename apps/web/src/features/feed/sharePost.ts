import { useCallback } from 'react';
import { useToast } from '../../ui';

/**
 * Sharing a feed post: the phone's share sheet with the post's link (`/p/<id>`), whose page gives
 * chat apps a preview (flair, text, image; never the author) and sends people to `/post/<id>`.
 * Without a share sheet (most desktops), the link is copied instead.
 */

/** What happened, for the toast: nothing to say after sharing or cancelling. */
export type ShareOutcome = 'shared' | 'cancelled' | 'copied' | 'failed';

/** The link that gets shared. */
export function sharePostUrl(postId: string, origin = window.location.origin): string {
  return `${origin}/p/${encodeURIComponent(postId)}`;
}

const isAbort = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';

export async function sharePost(postId: string): Promise<ShareOutcome> {
  const url = sharePostUrl(postId);
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ url });
      return 'shared';
    } catch (err) {
      // Cancelled by the person: say nothing. Any other refusal falls back to copying.
      if (isAbort(err)) return 'cancelled';
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/** `share(postId)`: shares or copies the link, and toasts when it was copied or couldn't be. */
export function useSharePost(): (postId: string) => Promise<void> {
  const toast = useToast();
  return useCallback(
    async (postId: string) => {
      const outcome = await sharePost(postId);
      if (outcome === 'copied') toast('Link copied');
      else if (outcome === 'failed') toast("Couldn't copy the link");
    },
    [toast],
  );
}
