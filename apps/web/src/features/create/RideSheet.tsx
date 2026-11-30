import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useCreateFlow } from '../../app/create/CreateFlowProvider';
import { ChipGroup, Segmented, Sheet, Stepper, TextAreaField, TextField, useToast } from '../../ui';
import { useCreateRide } from '../rides/hooks';
import { DayPicker } from './DayPicker';
import {
  checkRide, initialRideDraft, MAX_SEATS_FOR_OTHERS, RIDE_DESTINATION_MAX, RIDE_NOTE_MAX, RIDE_QUICK_PLACES,
  RIDE_TIME_STEP, rideSummary, rideTimeText, type RideDraft,
} from './rideDraft';
import { dayOptions } from './schedule';
import { SheetFooter } from './SheetFooter';
import { TimeStepper } from './TimeStepper';
import type { CreateSheetProps } from './types';
import s from './CreateSheet.module.css';

const DIRECTIONS = [
  { value: 'leaving', label: 'Leaving campus' },
  { value: 'returning', label: 'Coming back' },
] as const;

/** New ride (design: PNewRide). On success lands on the new ride's detail screen. */
export function RideSheet({ submitting, error, onClose }: CreateSheetProps) {
  const [now] = useState(() => new Date());
  const [draft, setDraft] = useState<RideDraft>(() => initialRideDraft(now));
  const days = useMemo(() => dayOptions(now, 7), [now]);
  const { submit } = useCreateFlow();
  const createRide = useCreateRide();
  const toast = useToast();
  const navigate = useNavigate();

  const set = <K extends keyof RideDraft>(key: K, value: RideDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const check = checkRide(draft, now);
  const destination = draft.destination.trim();
  const quickPick = (RIDE_QUICK_PLACES as readonly string[]).includes(destination) ? destination : null;
  const leaving = draft.direction === 'leaving';

  const onSubmit = async () => {
    if (!check.ok) return;
    const ride = await submit(() => createRide.mutateAsync(check.input));
    if (!ride) return;
    toast('Ride posted. Seat requests will come to your Messages.');
    navigate(`/rides/${ride.id}`);
  };

  return (
    <Sheet
      open
      title="New ride"
      variant="full"
      onClose={onClose}
      footer={
        <SheetFooter
          summary={rideSummary(draft, now)}
          check={check}
          cta="Post ride"
          submitting={submitting}
          error={error}
          onSubmit={onSubmit}
          note="You book the cab and split the fare. Seat requests come to your Messages."
        />
      }
    >
      <Segmented label="Direction" options={DIRECTIONS} value={draft.direction} onChange={(v) => set('direction', v)} />

      <div className={s.section}>
        <TextField
          label={leaving ? 'Where to?' : 'Coming back from'}
          display
          value={draft.destination}
          maxLength={RIDE_DESTINATION_MAX}
          placeholder="Search a place"
          autoComplete="off"
          onChange={(e) => set('destination', e.target.value)}
        />
        <div className={s.quickPicks}>
          <ChipGroup label="Quick picks" options={RIDE_QUICK_PLACES} value={quickPick} onChange={(p) => set('destination', p)} scroll />
        </div>
      </div>

      <div className={s.section}>
        <div className={s.label}>Date</div>
        <DayPicker label="Date" options={days} value={draft.slot.dayOffset} onChange={(dayOffset) => set('slot', { ...draft.slot, dayOffset })} />
      </div>

      <div className={s.section}>
        <div className={s.labelRow}>
          <span className={s.label}>Departure</span>
          <button
            type="button"
            className={s.linkButton}
            onClick={() => set('timing', draft.timing === 'window' ? 'exact' : 'window')}
          >
            {draft.timing === 'window' ? 'Exact time instead' : 'Use a 30-min window'}
          </button>
        </div>
        <TimeStepper
          label="Departure"
          minutes={draft.slot.minutes}
          text={rideTimeText(draft)}
          step={RIDE_TIME_STEP}
          onChange={(minutes) => set('slot', { ...draft.slot, minutes })}
        />
        <div className={s.hint}>
          {draft.timing === 'window' ? 'A window makes it easier for people to say yes.' : 'Riders will expect you right on time.'}
        </div>
      </div>

      <div className={s.section}>
        <Stepper
          label="Seats for others"
          hint="Not counting you"
          unit="seats"
          value={draft.seatsForOthers}
          min={1}
          max={MAX_SEATS_FOR_OTHERS}
          onChange={(v) => set('seatsForOthers', v)}
        />
      </div>

      <div className={s.section}>
        <TextAreaField
          label="Note"
          optional
          rows={2}
          max={RIDE_NOTE_MAX}
          value={draft.note}
          placeholder="Booking an Uber XL around 5:20. Small bags only."
          onChange={(e) => set('note', e.target.value)}
        />
      </div>
    </Sheet>
  );
}
