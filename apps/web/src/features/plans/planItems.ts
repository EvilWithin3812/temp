import type { Match, Plan } from '@circle/shared';
import { clock, dayLabel } from '../../lib/format';

/**
 * One row of the Plans list. Rides are group-chat plans; matches have no group chat, so a match
 * row opens the DM with the organizer (player) or my requests in Messages (organizer).
 */
export type PlanItem =
  | { kind: 'plan'; key: string; startsAt: string; plan: Plan }
  | { kind: 'match'; key: string; startsAt: string; match: Match };

/** Rides and my upcoming matches, merged by start time (soonest first). */
export function mergePlanItems(plans: Plan[], matches: Match[]): PlanItem[] {
  const items: PlanItem[] = [
    ...plans.map((plan): PlanItem => ({ kind: 'plan', key: `plan:${plan.id}`, startsAt: plan.startsAt, plan })),
    ...matches.map((match): PlanItem => ({ kind: 'match', key: `match:${match.id}`, startsAt: match.startsAt, match })),
  ];
  return items.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export const MY_REQUESTS_PATH = '/plans?tab=messages';

/** Where a match row goes: the organizer sees requests in Messages, a player opens the DM. */
export function matchHref(m: Pick<Match, 'isMine' | 'conversationId'>): string {
  return !m.isMine && m.conversationId ? `/messages/${m.conversationId}` : MY_REQUESTS_PATH;
}

const when = (iso: string, now?: Date) => `${dayLabel(iso, now)} · ${clock(iso)}`;

export function itemTitle(item: PlanItem): string {
  return item.kind === 'plan' ? item.plan.title : item.match.sport;
}

/** "Today · 7:00 PM · Main gate · 2 of 4 seats" / "Wed 2 Dec · 4:00 PM · 5 of 8". */
export function itemMeta(item: PlanItem, now?: Date): string {
  if (item.kind === 'plan') return `${when(item.startsAt, now)} · ${item.plan.subtitle}`;
  return `${when(item.startsAt, now)} · ${item.match.playersIn} of ${item.match.playersTotal}`;
}
