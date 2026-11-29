import { createRideInput, type CreateRideInput } from '@circle/shared';
import { plural } from '../../lib/format';
import { missing, validated, type DraftCheck } from './draft';
import { dayName, formatMinutes, formatWindow, isPast, nextSlot, slotIso, WINDOW_MINUTES, type Slot } from './schedule';

export const RIDE_TIME_STEP = 15;
export const RIDE_NOTE_MAX = createRideInput.shape.note.unwrap().maxLength ?? 200;
export const RIDE_DESTINATION_MAX = createRideInput.shape.destination.maxLength ?? 60;

/**
 * `seatsTotal` counts the organizer (a 4-seat ride with 2 members has 2 left), while the sheet
 * asks for "Seats for others". So others can go up to the schema's max minus one.
 */
const MAX_SEATS_TOTAL = createRideInput.shape.seatsTotal.maxValue ?? 6;
export const MAX_SEATS_FOR_OTHERS = MAX_SEATS_TOTAL - 1;

export const RIDE_QUICK_PLACES = [
  'IGI Airport T3', 'Knowledge Park II Metro', 'Pari Chowk', 'DLF Mall of India', 'New Delhi Rly Stn', 'Anand Vihar ISBT',
] as const;

export interface RideDraft {
  direction: CreateRideInput['direction'];
  destination: string;
  slot: Slot;
  timing: 'window' | 'exact';
  seatsForOthers: number;
  note: string;
}

export function initialRideDraft(now: Date): RideDraft {
  return {
    direction: 'leaving',
    destination: '',
    slot: nextSlot(now, RIDE_TIME_STEP, 60),
    timing: 'window',
    seatsForOthers: 3,
    note: '',
  };
}

/** "5:30–6:00 AM" for a window, "5:30 AM" for an exact time. */
export const rideTimeText = (d: RideDraft) =>
  d.timing === 'window' ? formatWindow(d.slot.minutes) : formatMinutes(d.slot.minutes);

export function checkRide(d: RideDraft, now: Date): DraftCheck<CreateRideInput> {
  const destination = d.destination.trim();
  if (!destination) return missing('Add a destination');
  if (destination.length > RIDE_DESTINATION_MAX) return missing('Shorten the destination');
  if (isPast(now, d.slot)) return missing('Pick a later time');
  const note = d.note.trim();
  if (note.length > RIDE_NOTE_MAX) return missing('Shorten the note');
  return validated(createRideInput, {
    direction: d.direction,
    destination,
    departAt: slotIso(now, d.slot),
    windowEnd: d.timing === 'window' ? slotIso(now, { ...d.slot, minutes: d.slot.minutes + WINDOW_MINUTES }) : undefined,
    seatsTotal: d.seatsForOthers + 1,
    note: note || undefined,
  });
}

/** Live footer line: "To IGI Airport T3 · Today · 5:30–6:00 AM · 3 seats". */
export function rideSummary(d: RideDraft, now: Date): string {
  const destination = d.destination.trim();
  if (!destination) return "Pick where you're headed to continue";
  const dir = d.direction === 'leaving' ? 'To' : 'From';
  return `${dir} ${destination} · ${dayName(now, d.slot.dayOffset)} · ${rideTimeText(d)} · ${plural(d.seatsForOthers, 'seat')}`;
}
