/**
 * Dev-only "Testing as": which seeded student the local backend treats as me (`X-Dev-User`).
 * Stored per browser tab (sessionStorage), so one tab can be the seller and another the buyer.
 * Only used while the backend runs with `AUTH_MODE=dev`; real sign-in replaces it.
 */
const KEY = 'circle.devUser';
export const DEFAULT_DEV_USER = 'E23BBAU0107';

export function getDevUser(): string {
  try {
    return sessionStorage.getItem(KEY) || DEFAULT_DEV_USER;
  } catch {
    return DEFAULT_DEV_USER;
  }
}

export function setDevUser(enrollment: string): void {
  try {
    sessionStorage.setItem(KEY, enrollment);
  } catch {
    /* storage unavailable: stays on the default for this tab */
  }
}
