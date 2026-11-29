/** Pure filters behind Explore's filter menus. Each takes `now` so results are testable. */

export const WHEN_FILTERS = [
  { value: 'any', label: 'Any time' },
  { value: 'today', label: 'Today' },
  { value: 'tomorrow', label: 'Tomorrow' },
  { value: 'weekend', label: 'This weekend' },
] as const;
export type WhenFilter = (typeof WHEN_FILTERS)[number]['value'];

const DAY_MS = 86_400_000;
const daysFromToday = (iso: string, now: Date) => {
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  return Math.round((start(d) - start(now)) / DAY_MS);
};

/** "This weekend" = the coming Saturday and Sunday (today included if it is one). */
export function matchesWhen(iso: string, when: WhenFilter, now: Date): boolean {
  const diff = daysFromToday(iso, now);
  switch (when) {
    case 'any':
      return true;
    case 'today':
      return diff === 0;
    case 'tomorrow':
      return diff === 1;
    case 'weekend': {
      const weekday = new Date(iso).getDay();
      return diff >= 0 && diff < 7 && (weekday === 6 || weekday === 0);
    }
  }
}

export const DESTINATION_FILTERS = [
  { value: 'all', label: 'Anywhere' },
  { value: 'airport', label: 'Airport' },
  { value: 'metro', label: 'Metro' },
  { value: 'delhi', label: 'Delhi' },
  { value: 'noida', label: 'Noida' },
] as const;
export type DestinationFilter = (typeof DESTINATION_FILTERS)[number]['value'];

/**
 * Destinations are free text, so areas are matched by well-known names. Extend these as
 * students post new places; a ride that matches nothing still shows under "Anywhere".
 */
const DESTINATION_PATTERNS: Record<Exclude<DestinationFilter, 'all'>, RegExp> = {
  airport: /airport|\bIGI\b|terminal|\bT[123]\b/i,
  metro: /metro/i,
  delhi: /delhi|anand vihar|connaught|\bCP\b|saket|hauz khas/i,
  noida: /noida|mall of india|pari chowk|knowledge park|greater noida/i,
};

export function matchesDestination(destination: string, filter: DestinationFilter): boolean {
  return filter === 'all' || DESTINATION_PATTERNS[filter].test(destination);
}

export const LOST_FILTERS = [
  { value: 'all', label: 'Lost and found' },
  { value: 'lost', label: 'Lost only' },
  { value: 'found', label: 'Found only' },
] as const;
export type LostFilter = (typeof LOST_FILTERS)[number]['value'];
