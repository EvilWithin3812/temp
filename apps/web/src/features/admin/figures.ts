import { USD_TO_INR, type Figure } from '@circle/shared';

/** Pure number formatting and maths for the admin page. */

/** How a figure moved against the previous period. */
export type Change =
  | { kind: 'none' } // no previous period (e.g. range "All"): show nothing
  | { kind: 'new' } // previous was 0: a percentage means nothing, show "—"
  | { kind: 'up' | 'down' | 'flat'; pct: number };

export function change({ value, previous }: Figure): Change {
  if (previous === null) return { kind: 'none' };
  if (previous === 0) return value === 0 ? { kind: 'flat', pct: 0 } : { kind: 'new' };
  const pct = Math.round(((value - previous) / previous) * 100);
  if (pct > 0) return { kind: 'up', pct };
  if (pct < 0) return { kind: 'down', pct: -pct };
  return { kind: 'flat', pct: 0 };
}

/** "▲ 12%", "▼ 4%", "0%", "—", or '' (nothing to compare with). */
export function changeText(c: Change): string {
  switch (c.kind) {
    case 'none': return '';
    case 'new': return '—';
    case 'flat': return '0%';
    case 'up': return `▲ ${c.pct}%`;
    case 'down': return `▼ ${c.pct}%`;
  }
}

/** Spoken form for screen readers: "up 12% on the previous period". */
export function changeLabel(c: Change): string {
  switch (c.kind) {
    case 'none': return '';
    case 'new': return 'nothing to compare with';
    case 'flat': return 'no change on the previous period';
    case 'up': return `up ${c.pct}% on the previous period`;
    case 'down': return `down ${c.pct}% on the previous period`;
  }
}

/** 1234 → "1,234" (Indian grouping). */
export const count = (n: number): string => Math.round(n).toLocaleString('en-IN');

/** A number or "—" when it couldn't be read. */
export const countOrDash = (n: number | null): string => (n === null ? '—' : count(n));

/** Bytes → "820 KB", "38 MB", "1.2 GB" (binary units, like Supabase and S3 show them). */
export function bytes(n: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const digits = v < 10 && i > 0 ? 1 : 0;
  return `${v.toFixed(digits).replace(/\.0$/, '')} ${units[i]}`;
}

/** Share as a whole percent, 0 when the whole is 0. */
export const percent = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** "$1.84" (AWS bills in USD). */
export const usd = (n: number): string => `$${n.toFixed(2)}`;

/** "≈ ₹156" using the display rate. */
export const inr = (usdAmount: number): string => `≈ ₹${Math.round(usdAmount * USD_TO_INR).toLocaleString('en-IN')}`;

/** 1 → "1st", 2 → "2nd", 3 → "3rd", 4 → "4th". */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

/** "just now", "3 min ago", "2 h ago". */
export function updatedAgo(iso: string, now = Date.now()): string {
  const mins = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  return `${Math.floor(mins / 60)} h ago`;
}

/** Heat map shades: 5 levels (0 = quietest … 4 = busiest) by quintile of all cells. */
export const HEAT_LEVELS = 5;

export function heatLevels(heat: number[][]): number[][] {
  const sorted = heat.flat().sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  const cuts = [0.2, 0.4, 0.6, 0.8].map(at);
  return heat.map((row) => row.map((v) => (v === 0 ? 0 : Math.max(1, cuts.filter((c) => v > c).length))));
}

/** The busiest cell: weekday (0 = Mon) and hour, or null when everything is 0. */
export function busiest(heat: number[][]): { day: number; hour: number } | null {
  let best = { day: 0, hour: 0, n: 0 };
  for (const [day, row] of heat.entries()) {
    for (const [hour, n] of row.entries()) if (n > best.n) best = { day, hour, n };
  }
  return best.n > 0 ? { day: best.day, hour: best.hour } : null;
}
