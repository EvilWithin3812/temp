import { createMatchInput, type CreateMatchInput, type SPORTS } from '@circle/shared';
import { missing, validated, type DraftCheck } from './draft';
import { dayName, formatMinutes, isPast, preferredSlot, slotIso, type Slot } from './schedule';

export type Sport = (typeof SPORTS)[number];

export const MATCH_TIME_STEP = 30;
export const MATCH_MIN_PLAYERS = createMatchInput.shape.playersTotal.minValue ?? 2;
export const MATCH_MAX_PLAYERS = createMatchInput.shape.playersTotal.maxValue ?? 30;

/** Usual group size per sport; picking a sport sets "Players in total" to this. */
export const SPORT_TYPICAL_PLAYERS: Record<Sport, number> = {
  Badminton: 4, Football: 10, Cricket: 12, Basketball: 6, Volleyball: 12, 'Table tennis': 2,
  'Lawn tennis': 4, Padel: 4, Squash: 2, Pickleball: 4, Swimming: 4, Pool: 2,
};

export interface MatchDraft {
  sport: Sport;
  slot: Slot;
  playersTotal: number;
  /** Including the organizer. Always below the total, so there's at least one spot to fill. */
  playersAlreadyIn: number;
}

export function initialMatchDraft(now: Date): MatchDraft {
  return { sport: 'Badminton', slot: preferredSlot(now, 19 * 60, MATCH_TIME_STEP, 30), playersTotal: 4, playersAlreadyIn: 2 };
}

/** Change the sport and reset the group size to what that sport usually needs. */
export function withSport(d: MatchDraft, sport: Sport): MatchDraft {
  const playersTotal = SPORT_TYPICAL_PLAYERS[sport];
  return { ...d, sport, playersTotal, playersAlreadyIn: Math.min(d.playersAlreadyIn, playersTotal - 1) };
}

/** Change the total, keeping "already in" below it. */
export function withTotal(d: MatchDraft, playersTotal: number): MatchDraft {
  return { ...d, playersTotal, playersAlreadyIn: Math.min(d.playersAlreadyIn, playersTotal - 1) };
}

export const playersNeeded = (d: MatchDraft) => Math.max(0, d.playersTotal - d.playersAlreadyIn);

export function checkMatch(d: MatchDraft, now: Date): DraftCheck<CreateMatchInput> {
  if (isPast(now, d.slot)) return missing('Pick a later time');
  return validated(createMatchInput, {
    sport: d.sport,
    startsAt: slotIso(now, d.slot),
    playersTotal: d.playersTotal,
    playersAlreadyIn: d.playersAlreadyIn,
  });
}

/** Live footer line: "Badminton · Today 7:00 PM · need 2". */
export function matchSummary(d: MatchDraft, now: Date): string {
  return `${d.sport} · ${dayName(now, d.slot.dayOffset)} ${formatMinutes(d.slot.minutes)} · need ${playersNeeded(d)}`;
}
