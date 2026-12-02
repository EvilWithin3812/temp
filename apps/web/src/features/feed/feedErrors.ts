import { ApiError } from '../../api';

/** The server's own words for a spam limit ("Slow down a bit, try again in N minutes."), otherwise `fallback`. */
export function feedErrorText(err: unknown, fallback: string): string {
  return err instanceof ApiError && err.code === 'rate_limited' ? err.message : fallback;
}
