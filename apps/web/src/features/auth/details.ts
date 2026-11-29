import type { Me } from '@circle/shared';

/** "2023 · 4th year" from an enrollment number like E23BBAU0107 and the year of study. */
export function batchLabel(enrollment: string, year: number): string {
  const yy = /^[A-Z](\d{2})/.exec(enrollment)?.[1];
  const ordinal = `${year}${ordinalSuffix(year)} year`;
  return yy ? `20${yy} · ${ordinal}` : ordinal;
}

function ordinalSuffix(n: number): string {
  if (n % 100 >= 11 && n % 100 <= 13) return 'th';
  return ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
}

/** How plan members can see you: "Kabir" or "Kabir M.". The initial option needs a surname. */
export function rideNameOptions(fullName: string): Array<{ value: Me['rideNameStyle']; label: string }> {
  const [first = '', second] = fullName.trim().split(/\s+/);
  const options: Array<{ value: Me['rideNameStyle']; label: string }> = [{ value: 'first', label: first }];
  if (second) options.push({ value: 'first_initial', label: `${first} ${second[0]!.toUpperCase()}.` });
  return options;
}

export function initials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '?';
}
