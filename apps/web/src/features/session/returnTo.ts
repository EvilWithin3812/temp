/**
 * Where a signed-out visitor was going (a shared post link, a ride…), kept for this tab only while
 * they sign in, then opened once (docs/TECH.md decision 40). Only paths inside the app: never
 * `//host`, a full URL or a backslash trick, so a link can't send anyone to another site.
 */
const KEY = 'circle.returnTo';

/** A path we may open after sign-in: inside the app, and not the sign-in page or the plain feed. */
export function isReturnPath(path: string): boolean {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return false;
  if (path === '/' || path.startsWith('/sign-in')) return false;
  try {
    return new URL(path, 'https://app.invalid').origin === 'https://app.invalid';
  } catch {
    return false;
  }
}

export function saveReturnTo(path: string): void {
  if (!isReturnPath(path)) return;
  try {
    sessionStorage.setItem(KEY, path);
  } catch {
    // Storage blocked (private mode): they land on the feed, as before.
  }
}

/** The saved path, once: it is forgotten as it's read. */
export function takeReturnTo(): string | null {
  try {
    const path = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return path !== null && isReturnPath(path) ? path : null;
  } catch {
    return null;
  }
}
