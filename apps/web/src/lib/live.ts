/** How often the bell, the DM list and the group chat lists re-check while Circle is on screen. */
export const LIVE_POLL_MS = 30_000;

/**
 * Query options for lists that should feel live (docs/TECH.md decision 36): re-check every
 * `LIVE_POLL_MS` while the app is visible, and at once when the student comes back to it. Nothing
 * runs while it's in the background or the phone is locked. A failed check doesn't stop the next one.
 */
export const LIVE_QUERY = {
  refetchInterval: LIVE_POLL_MS,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
} as const;
