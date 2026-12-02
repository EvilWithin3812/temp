import type { AdminRange } from '@circle/shared';
import { addDays, campusDay, campusDayStart, campusHourStart } from '../../campusTime';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** A stretch of time: instants [from, to) and the IST days it touches, [fromDay, toDay]. */
export interface Period {
  from: Date;
  to: Date;
  fromDay: string;
  toDay: string;
}

export interface RangePlan {
  range: AdminRange;
  /** `today` is hourly; every other range is daily. */
  bucket: 'hour' | 'day';
  current: Period;
  /** The same-length period just before (for ▲/▼); null for `all`. */
  previous: Period | null;
  /** Every bucket's start, oldest first (charts get a zero for empty buckets). */
  points: Date[];
}

/** Days per daily range, today included. `6m` is 26 weeks. */
const RANGE_DAYS: Record<Exclude<AdminRange, 'today' | 'all'>, number> = { '7d': 7, '30d': 30, '6m': 182 };

function dailyPoints(fromDay: string, toDay: string): Date[] {
  const points: Date[] = [];
  for (let d = fromDay; d <= toDay; d = addDays(d, 1)) points.push(campusDayStart(d));
  return points;
}

/**
 * The windows for a range, in IST (docs/TECH.md decision 29):
 * - `today`: IST midnight → now, hourly; compared with yesterday up to the same time.
 * - `7d`, `30d`, `6m`: the last N IST days (today included), daily; compared with the N days before.
 * - `all`: from the first day with any data (`firstData`), daily; nothing to compare with.
 */
export function planRange(range: AdminRange, now: Date, firstData: Date | null): RangePlan {
  const today = campusDay(now);
  if (range === 'today') {
    const from = campusDayStart(today);
    const points: Date[] = [];
    for (let h = from; h <= campusHourStart(now); h = new Date(h.getTime() + HOUR_MS)) points.push(h);
    const yesterday = addDays(today, -1);
    return {
      range,
      bucket: 'hour',
      current: { from, to: now, fromDay: today, toDay: today },
      previous: { from: new Date(from.getTime() - DAY_MS), to: new Date(now.getTime() - DAY_MS), fromDay: yesterday, toDay: yesterday },
      points,
    };
  }
  if (range === 'all') {
    const first = firstData && firstData < now ? campusDay(firstData) : today;
    return {
      range,
      bucket: 'day',
      current: { from: campusDayStart(first), to: now, fromDay: first, toDay: today },
      previous: null,
      points: dailyPoints(first, today),
    };
  }
  const days = RANGE_DAYS[range];
  const fromDay = addDays(today, -(days - 1));
  const from = campusDayStart(fromDay);
  const prevFromDay = addDays(fromDay, -days);
  return {
    range,
    bucket: 'day',
    current: { from, to: now, fromDay, toDay: today },
    previous: { from: campusDayStart(prevFromDay), to: from, fromDay: prevFromDay, toDay: addDays(fromDay, -1) },
    points: dailyPoints(fromDay, today),
  };
}
