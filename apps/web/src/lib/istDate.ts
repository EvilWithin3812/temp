import { STATS_TIME_ZONE } from '@circle/shared';

/** Dates and hours on India time (`STATS_TIME_ZONE`), whatever the phone's own zone is. */

const DAY_KEY = new Intl.DateTimeFormat('en-CA', { timeZone: STATS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: STATS_TIME_ZONE, hour: 'numeric', hourCycle: 'h23' });
const WEEKDAY = new Intl.DateTimeFormat('en-GB', { timeZone: STATS_TIME_ZONE, weekday: 'short' });
const CLOCK = new Intl.DateTimeFormat('en-US', { timeZone: STATS_TIME_ZONE, hour: 'numeric', minute: '2-digit' });

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** The IST calendar day of an instant, as `YYYY-MM-DD`. */
export function istDayKey(at: Date | string): string {
  return DAY_KEY.format(new Date(at));
}

/** The IST hour (0–23) of an instant. */
export function istHour(at: Date | string): number {
  return Number(HOUR.format(new Date(at))) % 24;
}

/** The IST weekday of an instant, 0 = Monday … 6 = Sunday. */
export function istWeekday(at: Date | string): number {
  return WEEKDAYS.indexOf(WEEKDAY.format(new Date(at)));
}

/** The instant an IST day (`YYYY-MM-DD`) starts, plus `hour` hours, as ISO. */
export function istStart(dayKey: string, hour = 0): string {
  return new Date(new Date(`${dayKey}T00:00:00+05:30`).getTime() + hour * 3_600_000).toISOString();
}

/** `YYYY-MM-DD` shifted by `days` (calendar arithmetic, no time zone involved). */
export function addDays(dayKey: string, days: number): string {
  const d = new Date(`${dayKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** `2026-12-02` → "2 Dec". A date only: never a time. */
export function dayMonth(dayKey: string): string {
  const [, m, d] = dayKey.split('-').map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]}`;
}

/** "today", "yesterday" or "2 Dec" for a `YYYY-MM-DD` day, relative to today in IST. */
export function relativeDay(dayKey: string, now: Date = new Date()): string {
  const today = istDayKey(now);
  if (dayKey === today) return 'today';
  if (dayKey === addDays(today, -1)) return 'yesterday';
  return dayMonth(dayKey);
}

/** "9:41 pm" in IST. */
export function istClock(at: Date | string): string {
  return CLOCK.format(new Date(at)).replace(/\s?([AP])M$/, (_, x: string) => ` ${x.toLowerCase()}m`);
}

/** Hour of day as a short label: 0 → "12 am", 12 → "noon", 22 → "10 pm". */
export function hourLabel(hour: number): string {
  if (hour === 0) return '12 am';
  if (hour === 12) return 'noon';
  return hour < 12 ? `${hour} am` : `${hour - 12} pm`;
}

export const WEEKDAY_LABELS = WEEKDAYS;
