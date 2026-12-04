/**
 * Campus time (IST, UTC+5:30, no daylight saving; `STATS_TIME_ZONE` in packages/shared). Days,
 * hours and "today" on the admin page and in the active-user marks are IST. Stored times stay UTC.
 */
export const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** The wall clock in IST, as a Date whose UTC fields read as IST. Internal. */
const shifted = (at: Date) => new Date(at.getTime() + IST_OFFSET_MS);

/** The IST date `YYYY-MM-DD` of an instant. */
export function campusDay(at: Date): string {
  return shifted(at).toISOString().slice(0, 10);
}

/** The instant IST midnight starts `day` (`YYYY-MM-DD`). */
export function campusDayStart(day: string): Date {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) - IST_OFFSET_MS);
}

/** `day` plus `n` days (negative goes back). */
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** The start of the IST hour `at` falls in (stats.counts rows are keyed by it; IST hours start at :30 UTC). */
export function campusHourStart(at: Date): Date {
  return new Date(Math.floor((at.getTime() + IST_OFFSET_MS) / HOUR_MS) * HOUR_MS - IST_OFFSET_MS);
}

/** IST hour of day, 0..23. */
export function campusHour(at: Date): number {
  return shifted(at).getUTCHours();
}

/** IST weekday, 0 = Monday … 6 = Sunday. */
export function campusWeekday(at: Date): number {
  return (shifted(at).getUTCDay() + 6) % 7;
}

/** An instant as IST ISO 8601 with its offset: `2026-12-01T00:00:00+05:30`. */
export function campusIso(at: Date): string {
  return `${shifted(at).toISOString().slice(0, 19)}+05:30`;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Campus time (IST), e.g. "Mon 2 Nov, 3:30 pm": the bell and shared-link previews. */
export function campusWhen(at: Date): string {
  const t = shifted(at);
  const h = t.getUTCHours();
  const minutes = String(t.getUTCMinutes()).padStart(2, '0');
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${WEEKDAYS[t.getUTCDay()]} ${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}, ${hour12}:${minutes} ${h < 12 ? 'am' : 'pm'}`;
}
