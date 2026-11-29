import type { NameStyle } from './types';

/** "Kabir" for `first`, "Kabir M." for `first_initial` (just the first name when there is no surname). */
export function displayName(fullName: string, style: NameStyle): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const first = parts[0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1] : undefined;
  if (style === 'first_initial' && last) return `${first} ${last.charAt(0).toUpperCase()}.`;
  return first;
}
