import type { Me, Visibility } from '@circle/shared';

export const VISIBILITY_FIELDS: Array<{ key: keyof Visibility; label: string }> = [
  { key: 'course', label: 'Course' },
  { key: 'year', label: 'Year' },
  { key: 'interests', label: 'Interests' },
];

export const ordinalYear = (y: number) => `${y}${['th', 'st', 'nd', 'rd'][y % 100 > 10 && y % 100 < 14 ? 0 : y % 10] ?? 'th'} year`;

/** The name plan members see: always the first name. */
export const planName = (me: Me) => me.firstName;

/**
 * How my name shows on a post, reply or Lost & Found item I sign: "Kabir · BBA (Hons) · 4th year"
 * (course and year only when I show them). Never my enrollment number.
 */
export function signedName(me: Me): string {
  const bits = [me.firstName];
  if (me.visibility.course && me.course) bits.push(me.course);
  if (me.visibility.year && me.year) bits.push(ordinalYear(me.year));
  return bits.join(' · ');
}

/** What plan members see, e.g. "BBA (Hons) · 4th year" — never the email. No profile photos: initials only. */
export function visibilityPreview(me: Me): string {
  const bits: string[] = [];
  if (me.visibility.course && me.course) bits.push(me.course);
  if (me.visibility.year && me.year) bits.push(ordinalYear(me.year));
  if (me.visibility.interests) bits.push('your interests');
  return bits.length ? bits.join(' · ') : 'first name only';
}
