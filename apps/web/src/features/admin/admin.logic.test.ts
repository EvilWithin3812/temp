import { describe, expect, it } from 'vitest';
import { addDays, dayMonth, hourLabel, istClock, istDayKey, istHour, istStart, istWeekday, relativeDay } from '../../lib/istDate';
import { parseAdminTab, parsePeopleFilters, parseRange, peopleParams, tabHref } from './adminUrl';
import { busiest, bytes, change, changeText, heatLevels, inr, ordinal, percent, updatedAgo, usd } from './figures';

describe('admin figures', () => {
  it('compares with the previous period: ▲ / ▼ / 0% / — / nothing', () => {
    expect(changeText(change({ value: 112, previous: 100 }))).toBe('▲ 12%');
    expect(changeText(change({ value: 80, previous: 100 }))).toBe('▼ 20%');
    expect(changeText(change({ value: 100, previous: 100 }))).toBe('0%');
    expect(changeText(change({ value: 5, previous: 0 }))).toBe('—');
    expect(changeText(change({ value: 0, previous: 0 }))).toBe('0%');
    expect(changeText(change({ value: 5, previous: null }))).toBe('');
  });

  it('formats bytes, money, ordinals and percentages', () => {
    expect(bytes(38 * 1024 * 1024)).toBe('38 MB');
    expect(bytes(1.2 * 1024 ** 3)).toBe('1.2 GB');
    expect(bytes(512)).toBe('512 B');
    expect(usd(1.8)).toBe('$1.80');
    expect(inr(2)).toBe('≈ ₹170');
    expect([1, 2, 3, 4, 11, 12, 13, 21].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st']);
    expect(percent(16, 25)).toBe(64);
    expect(percent(3, 0)).toBe(0);
  });

  it('says how long ago the system numbers were read', () => {
    const now = Date.parse('2026-12-02T10:00:00Z');
    expect(updatedAgo('2026-12-02T09:59:40Z', now)).toBe('just now');
    expect(updatedAgo('2026-12-02T09:57:00Z', now)).toBe('3 min ago');
    expect(updatedAgo('2026-12-02T07:30:00Z', now)).toBe('2 h ago');
  });

  it('shades the heat map in 5 levels by quintile, 0 for no activity', () => {
    const heat = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => d * 24 + h));
    const levels = heatLevels(heat);
    const flat = levels.flat();
    expect(flat).toHaveLength(168);
    expect(flat[0]).toBe(0);
    expect(new Set(flat)).toEqual(new Set([0, 1, 2, 3, 4]));
    expect(flat[167]).toBe(4);
    expect(heatLevels(heat.map((r) => r.map(() => 0))).flat().every((l) => l === 0)).toBe(true);
    expect(busiest(heat)).toEqual({ day: 6, hour: 23 });
    expect(busiest(heat.map((r) => r.map(() => 0)))).toBeNull();
  });
});

describe('IST dates', () => {
  it('reads days, hours and weekdays on India time', () => {
    expect(istDayKey('2026-12-01T20:00:00Z')).toBe('2026-12-02'); // 1:30 am IST
    expect(istHour('2026-12-01T20:00:00Z')).toBe(1);
    expect(istWeekday('2026-11-30T00:00:00Z')).toBe(0); // a Monday
    expect(istStart('2026-12-02', 21)).toBe('2026-12-02T15:30:00.000Z');
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
  });

  it('shows dates without times, and clocks only where asked', () => {
    const now = new Date('2026-12-02T10:00:00Z');
    expect(dayMonth('2026-12-02')).toBe('2 Dec');
    expect(relativeDay('2026-12-02', now)).toBe('today');
    expect(relativeDay('2026-12-01', now)).toBe('yesterday');
    expect(relativeDay('2026-11-20', now)).toBe('20 Nov');
    expect(istClock('2026-12-02T16:11:00Z')).toBe('9:41 pm');
    expect([0, 9, 12, 22].map(hourLabel)).toEqual(['12 am', '9 am', 'noon', '10 pm']);
  });
});

describe('admin URLs', () => {
  it('maps paths to tabs; anything else is not a page', () => {
    expect(parseAdminTab('')).toBe('overview');
    expect(parseAdminTab(undefined)).toBe('overview');
    expect(parseAdminTab('people')).toBe('people');
    expect(parseAdminTab('system/')).toBe('system');
    expect(parseAdminTab('overview')).toBeNull();
    expect(parseAdminTab('export')).toBeNull();
    expect(parseAdminTab('people/x')).toBeNull();
  });

  it('reads the range (default 7d) and keeps it between Overview and Activity', () => {
    expect(parseRange(new URLSearchParams('range=30d'))).toBe('30d');
    expect(parseRange(new URLSearchParams('range=1y'))).toBe('7d');
    expect(parseRange(new URLSearchParams())).toBe('7d');
    expect(tabHref('activity', '30d')).toBe('/admin/activity?range=30d');
    expect(tabHref('overview', '7d')).toBe('/admin');
    expect(tabHref('people', '30d')).toBe('/admin/people');
  });

  it('reads People filters, dropping anything invalid, and writes them back', () => {
    const filters = parsePeopleFilters(new URLSearchParams('q=%20diya%20&kind=staff&course=CSE&batch=2023'));
    expect(filters).toEqual({ q: 'diya', kind: 'staff', course: 'CSE', batch: 2023 });
    expect(parsePeopleFilters(new URLSearchParams('kind=alien&batch=x&q='))).toEqual({});
    expect(peopleParams(filters).toString()).toBe('q=diya&kind=staff&course=CSE&batch=2023');
  });
});
