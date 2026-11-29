/** Seed times relative to "now" so the prototype always looks fresh. */
export const minutesAgo = (m: number, now = Date.now()) => new Date(now - m * 60_000).toISOString();
export const hoursAgo = (h: number, now = Date.now()) => minutesAgo(h * 60, now);

/** A wall-clock time `days` from today, e.g. at(6, 5, 30) → 05:30 six days from now. */
export function at(days: number, hours: number, minutes = 0, now = new Date()): string {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  d.setHours(hours, minutes, 0, 0);
  return d.toISOString();
}
