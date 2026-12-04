import { useCallback } from 'react';
import { useToast } from '../../ui';

/**
 * Sharing a link: the phone's share sheet with a short line and the link. Without a share sheet
 * (most desktops), or if it refuses for a reason other than the person cancelling, the line and the
 * link are copied instead. Used by posts (`/p/<id>`) and by rides, games, listings and Lost & Found
 * items (`/s/<kind>/<id>`). The line never names a person.
 */

/** What happened, for the toast: nothing to say after sharing or cancelling. */
export type ShareOutcome = 'shared' | 'cancelled' | 'copied' | 'failed';

/** What gets shared: one plain line and the link. */
export interface ShareTarget {
  text: string;
  url: string;
}

const isAbort = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';

export async function shareLink({ text, url }: ShareTarget): Promise<ShareOutcome> {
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

/** `share(target)`: shares or copies the line and link, and toasts when it was copied or couldn't be. */
export function useShareLink(): (target: ShareTarget) => Promise<void> {
  const toast = useToast();
  return useCallback(
    async (target: ShareTarget) => {
      const outcome = await shareLink(target);
      if (outcome === 'copied') toast('Link copied');
      else if (outcome === 'failed') toast("Couldn't copy the link");
    },
    [toast],
  );
}
