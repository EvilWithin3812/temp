/**
 * Pure date/time helpers for the create sheets. A sheet picks a day (offset from today) and a
 * wall-clock time in minutes after midnight; these turn that into ISO strings and labels.
 * Everything takes `now` explicitly so it is testable and stable while a sheet is open.
 */

export const MINUTES_PER_DAY = 24 * 60;

/** Length of a ride's departure window. */
export const WINDOW_MINUTES = 30;

export interface Slot {
  /** 0 = today, 1 = tomorrow… */
  dayOffset: number;
  /** Minutes after local midnight, 0…1439. */
  minutes: number;
}

/** Local midnight `dayOffset` days from `now`. */
export function dayStart(now: Date, dayOffset: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset);
}

/** The instant for a slot. Minutes past 1439 roll into the next day (e.g. a window ending after midnight). */
export function slotDate(now: Date, { dayOffset, minutes }: Slot): Date {
  const d = dayStart(now, dayOffset);
  d.setHours(0, minutes, 0, 0);
  return d;
}

export const slotIso = (now: Date, slot: Slot) => slotDate(now, slot).toISOString();

export const isPast = (now: Date, slot: Slot) => slotDate(now, slot).getTime() <= now.getTime();

/** Keep a time inside one day: stepping never wraps past midnight. */
export const clampMinutes = (m: number) => Math.min(MINUTES_PER_DAY - 1, Math.max(0, m));

function parts(m: number) {
  const wrapped = ((m % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const h = Math.floor(wrapped / 60);
  return { hour: h % 12 || 12, min: String(wrapped % 60).padStart(2, '0'), ampm: h < 12 ? 'AM' : 'PM' };
}

/** 330 → "5:30 AM" */
export function formatMinutes(m: number): string {
  const p = parts(m);
  return `${p.hour}:${p.min} ${p.ampm}`;
}

/** 330 → "5:30–6:00 AM"; 705 → "11:45 AM–12:15 PM" (AM/PM shown once when shared). */
export function formatWindow(start: number, length = WINDOW_MINUTES): string {
  const a = parts(start);
  const b = parts(start + length);
  return a.ampm === b.ampm ? `${a.hour}:${a.min}–${b.hour}:${b.min} ${b.ampm}` : `${formatMinutes(start)}–${formatMinutes(start + length)}`;
}

/**
 * The first slot at least `leadMinutes` from now, rounded up to `step`.
 * Rolls to tomorrow when that lands past midnight.
 */
export function nextSlot(now: Date, step: number, leadMinutes: number): Slot {
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const target = Math.ceil((nowMinutes + leadMinutes) / step) * step;
  if (target < MINUTES_PER_DAY) return { dayOffset: 0, minutes: target };
  return { dayOffset: 1, minutes: target - MINUTES_PER_DAY };
}

/** A preferred time today (e.g. 7 PM), or `nextSlot` if that has already passed. */
export function preferredSlot(now: Date, preferredMinutes: number, step: number, leadMinutes: number): Slot {
  const preferred = { dayOffset: 0, minutes: preferredMinutes };
  const earliest = nextSlot(now, step, leadMinutes);
  return slotDate(now, preferred) >= slotDate(now, earliest) ? preferred : earliest;
}

export interface DayOption {
  offset: number;
  /** "Today", "Tomorrow", "Tue" */
  top: string;
  /** "Sun 29", "Mon 30", "1 Dec" */
  label: string;
}

/** Day choices starting today: Today · Tomorrow · then weekday + date. */
export function dayOptions(now: Date, count: number): DayOption[] {
  return Array.from({ length: count }, (_, offset) => {
    const d = dayStart(now, offset);
    const weekday = d.toLocaleDateString('en-GB', { weekday: 'short' });
    const dayMonth = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    if (offset === 0) return { offset, top: 'Today', label: `${weekday} ${d.getDate()}` };
    if (offset === 1) return { offset, top: 'Tomorrow', label: `${weekday} ${d.getDate()}` };
    return { offset, top: weekday, label: dayMonth };
  });
}

/** Short name for a day offset in summaries: "Today", "Tomorrow", "Tue 1 Dec". */
export function dayName(now: Date, dayOffset: number): string {
  const o = dayOptions(now, dayOffset + 1)[dayOffset]!;
  return dayOffset < 2 ? o.top : `${o.top} ${o.label}`;
}
