import { describe, expect, it } from 'vitest';
import { countdown, dayLabel, rupees, timeAgo } from './format';

describe('format', () => {
  const now = new Date('2026-11-29T12:00:00').getTime();
  it('timeAgo', () => {
    expect(timeAgo(new Date(now - 34 * 60_000).toISOString(), now)).toBe('34m');
    expect(timeAgo(new Date(now - 2 * 3_600_000).toISOString(), now)).toBe('2h');
    expect(timeAgo(new Date(now - 3 * 86_400_000).toISOString(), now)).toBe('3d');
  });
  it('dayLabel', () => {
    expect(dayLabel(new Date('2026-11-29T18:00:00').toISOString(), new Date(now))).toBe('Today');
    expect(dayLabel(new Date('2026-11-30T06:00:00').toISOString(), new Date(now))).toBe('Tomorrow');
  });
  it('countdown', () => {
    expect(countdown(new Date(now + 2 * 3_600_000).toISOString(), now)).toBe('In 2 hours');
  });
  it('rupees', () => {
    expect(rupees(320000)).toBe('₹3,200');
  });
});
