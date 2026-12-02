import { describe, expect, it } from 'vitest';
import { planRange } from './ranges';

// 2026-12-02 15:40 IST.
const NOW = new Date('2026-12-02T10:10:00Z');

describe('admin ranges (IST)', () => {
  it('today: IST midnight → now, hourly, compared with yesterday up to the same time', () => {
    const p = planRange('today', NOW, null);
    expect(p.bucket).toBe('hour');
    expect(p.current).toEqual({ from: new Date('2026-12-01T18:30:00Z'), to: NOW, fromDay: '2026-12-02', toDay: '2026-12-02' });
    expect(p.previous).toEqual({
      from: new Date('2026-11-30T18:30:00Z'),
      to: new Date('2026-12-01T10:10:00Z'),
      fromDay: '2026-12-01',
      toDay: '2026-12-01',
    });
    // 00:00 … 15:00 IST: 16 hourly points, each starting at :30 UTC.
    expect(p.points).toHaveLength(16);
    expect(p.points[0]).toEqual(new Date('2026-12-01T18:30:00Z'));
    expect(p.points.at(-1)).toEqual(new Date('2026-12-02T09:30:00Z'));
  });

  it('just after IST midnight, today has one point', () => {
    const p = planRange('today', new Date('2026-12-01T18:31:00Z'), null);
    expect(p.points).toEqual([new Date('2026-12-01T18:30:00Z')]);
    expect(p.current.fromDay).toBe('2026-12-02');
  });

  it('7d: the last 7 IST days including today, against the 7 before', () => {
    const p = planRange('7d', NOW, null);
    expect(p.bucket).toBe('day');
    expect(p.current).toEqual({ from: new Date('2026-11-25T18:30:00Z'), to: NOW, fromDay: '2026-11-26', toDay: '2026-12-02' });
    expect(p.previous).toEqual({
      from: new Date('2026-11-18T18:30:00Z'),
      to: new Date('2026-11-25T18:30:00Z'),
      fromDay: '2026-11-19',
      toDay: '2026-11-25',
    });
    expect(p.points).toHaveLength(7);
    expect(p.points.at(-1)).toEqual(new Date('2026-12-01T18:30:00Z'));
  });

  it('30d and 6m (26 weeks) are daily with an equal previous period', () => {
    expect(planRange('30d', NOW, null).points).toHaveLength(30);
    const six = planRange('6m', NOW, null);
    expect(six.points).toHaveLength(182);
    expect(six.previous!.to).toEqual(six.current.from);
    expect(six.current.fromDay).toBe('2026-06-04');
    expect(six.previous!.fromDay).toBe('2025-12-04');
  });

  it('all: from the first day with data, daily, nothing to compare with', () => {
    const p = planRange('all', NOW, new Date('2026-11-29T20:00:00Z')); // 30 Nov 01:30 IST
    expect(p.previous).toBeNull();
    expect(p.current.fromDay).toBe('2026-11-30');
    expect(p.points).toHaveLength(3);
    expect(planRange('all', NOW, null).points).toHaveLength(1);
  });
});
