import { describe, expect, it } from 'vitest';
import { dayName, dayOptions, formatMinutes, formatWindow, isPast, nextSlot, preferredSlot, slotDate, slotIso } from './schedule';

// Sunday 29 November 2026, 10:07 local time.
const now = new Date(2026, 10, 29, 10, 7);

describe('schedule helpers', () => {
  it('formats minutes after midnight', () => {
    expect(formatMinutes(0)).toBe('12:00 AM');
    expect(formatMinutes(330)).toBe('5:30 AM');
    expect(formatMinutes(12 * 60)).toBe('12:00 PM');
    expect(formatMinutes(19 * 60 + 15)).toBe('7:15 PM');
  });

  it('formats a 30-min window, sharing AM/PM when it can', () => {
    expect(formatWindow(330)).toBe('5:30–6:00 AM');
    expect(formatWindow(11 * 60 + 45)).toBe('11:45 AM–12:15 PM');
  });

  it('builds local instants from a day offset and minutes', () => {
    expect(slotDate(now, { dayOffset: 0, minutes: 330 })).toEqual(new Date(2026, 10, 29, 5, 30));
    expect(slotDate(now, { dayOffset: 6, minutes: 330 })).toEqual(new Date(2026, 11, 5, 5, 30));
    // A window end past midnight rolls into the next day.
    expect(slotDate(now, { dayOffset: 0, minutes: 23 * 60 + 50 + 30 })).toEqual(new Date(2026, 10, 30, 0, 20));
    expect(slotIso(now, { dayOffset: 1, minutes: 60 })).toBe(new Date(2026, 10, 30, 1, 0).toISOString());
  });

  it('knows when a slot has passed', () => {
    expect(isPast(now, { dayOffset: 0, minutes: 330 })).toBe(true);
    expect(isPast(now, { dayOffset: 0, minutes: 11 * 60 })).toBe(false);
    expect(isPast(now, { dayOffset: 1, minutes: 0 })).toBe(false);
  });

  it('suggests the next rounded slot, rolling to tomorrow near midnight', () => {
    expect(nextSlot(now, 15, 60)).toEqual({ dayOffset: 0, minutes: 11 * 60 + 15 });
    expect(nextSlot(new Date(2026, 10, 29, 23, 30), 15, 60)).toEqual({ dayOffset: 1, minutes: 30 });
  });

  it('keeps a preferred time unless it has passed', () => {
    expect(preferredSlot(now, 19 * 60, 30, 30)).toEqual({ dayOffset: 0, minutes: 19 * 60 });
    expect(preferredSlot(new Date(2026, 10, 29, 20, 0), 19 * 60, 30, 30)).toEqual({ dayOffset: 0, minutes: 20 * 60 + 30 });
  });

  it('lists days as Today · Tomorrow · weekday + date', () => {
    expect(dayOptions(now, 4)).toEqual([
      { offset: 0, top: 'Today', label: 'Sun 29' },
      { offset: 1, top: 'Tomorrow', label: 'Mon 30' },
      { offset: 2, top: 'Tue', label: '1 Dec' },
      { offset: 3, top: 'Wed', label: '2 Dec' },
    ]);
    expect(dayName(now, 0)).toBe('Today');
    expect(dayName(now, 1)).toBe('Tomorrow');
    expect(dayName(now, 6)).toBe('Sat 5 Dec');
  });
});
