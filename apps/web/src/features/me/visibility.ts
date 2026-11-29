import type { Me, Visibility } from '@circle/shared';

export const VISIBILITY_FIELDS: Array<{ key: keyof Visibility; label: string }> = [
  { key: 'photo', label: 'Photo' },
  { key: 'course', label: 'Course' },
  { key: 'year', label: 'Year' },
  { key: 'interests', label: 'Interests' },
];

export const ordinalYear = (y: number) => `${y}${['th', 'st', 'nd', 'rd'][y % 100 > 10 && y % 100 < 14 ? 0 : y % 10] ?? 'th'} year`;

/** The name plan members see: always the first name. */
export const planName = (me: Me) => me.firstName;

/** What plan members see, e.g. "with photo · BBA (Hons) · 4th year" — never the email. */
export function visibilityPreview(me: Me): string {
  const bits: string[] = [];
  if (me.visibility.photo) bits.push('with photo');
  if (me.visibility.course && me.course) bits.push(me.course);
  if (me.visibility.year && me.year) bits.push(ordinalYear(me.year));
  if (me.visibility.interests) bits.push('your interests');
  return bits.length ? bits.join(' · ') : 'first name only';
}
