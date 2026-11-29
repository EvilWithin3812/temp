/**
 * Dev-only "Testing as": which seeded student the local backend treats as me (`X-Dev-User`).
 * Stored per browser tab (sessionStorage), so one tab can be the seller and another the buyer.
 * Null until picked: the header is sent only then. The backend reads it only with
 * `AUTH_MODE=dev`, and a real session always wins over it.
 */
const KEY = 'circle.devUser';

export function getDevUser(): string | null {
  try {
    return sessionStorage.getItem(KEY) || null;
  } catch {
    return null;
  }
}

export function setDevUser(enrollment: string): void {
  try {
    sessionStorage.setItem(KEY, enrollment);
  } catch {
    /* storage unavailable: no dev user for this tab */
  }
}
