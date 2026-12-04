/**
 * Sharing (docs/TECH.md decisions 28, 40, 41): how a shared post's text is cut for a link preview and
 * for the message that goes with the link. Never anything about the author.
 */

/** Characters of post text in a link preview (before the "…"). */
export const SHARE_EXCERPT_MAX = 100;

/** Characters of post text in the share message ("On Cirxle: \"…\""). */
export const SHARE_MESSAGE_MAX = 80;

/**
 * Whitespace collapsed; longer than `max` characters → cut at the last word boundary (dropping a
 * trailing `.,;:`), with "…".
 * Counts code points, so an emoji is never split.
 */
export function excerpt(text: string, max = SHARE_EXCERPT_MAX): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const chars = Array.from(flat);
  if (chars.length <= max) return flat;
  const head = chars.slice(0, max).join('');
  // A word ending exactly at the limit stays; otherwise drop the partial word (unless it's the only one).
  const space = chars[max] === ' ' ? head.length : head.lastIndexOf(' ');
  const cut = space > 0 ? head.slice(0, space) : head;
  return `${cut.replace(/[\s.,;:]+$/, '')}…`;
}

/** The line that goes with a shared post's link: `On Cirxle: "Is the library open…"`. */
export const shareMessage = (postText: string): string => `On Cirxle: "${excerpt(postText, SHARE_MESSAGE_MAX)}"`;
