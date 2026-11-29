import { useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { SPORTS } from '@circle/shared';
import { useCreateFlow } from '../../app/create/CreateFlowProvider';
import { Icon, Sheet, Stepper, useToast } from '../../ui';
import { cx } from '../../lib/cx';
import { useCreateMatch } from '../sports/hooks';
import { DayPicker } from './DayPicker';
import {
  checkMatch, initialMatchDraft, MATCH_MAX_PLAYERS, MATCH_MIN_PLAYERS, MATCH_TIME_STEP, matchSummary, playersNeeded,
  withSport, withTotal, type MatchDraft, type Sport,
} from './matchDraft';
import { dayOptions, formatMinutes } from './schedule';
import { SheetFooter } from './SheetFooter';
import { TimeStepper } from './TimeStepper';
import type { CreateSheetProps } from './types';
import s from './CreateSheet.module.css';
import x from './MatchSheet.module.css';

/** Find players (design: PNewMatch). */
export function MatchSheet({ submitting, error, onClose }: CreateSheetProps) {
  const [now] = useState(() => new Date());
  const [draft, setDraft] = useState<MatchDraft>(() => initialMatchDraft(now));
  const days = useMemo(() => dayOptions(now, 7), [now]);
  const sportId = useId();
  const { submit } = useCreateFlow();
  const createMatch = useCreateMatch();
  const toast = useToast();
  const navigate = useNavigate();

  const check = checkMatch(draft, now);
  const need = playersNeeded(draft);

  const onSubmit = async () => {
    if (!check.ok) return;
    const match = await submit(() => createMatch.mutateAsync(check.input));
    if (!match) return;
    toast('Posted. Requests will come to your Messages.');
    navigate('/explore/sports');
  };

  return (
    <Sheet
      open
      title="Find players"
      variant="full"
      onClose={onClose}
      footer={
        <SheetFooter
          summary={matchSummary(draft, now)}
          check={check}
          cta="Post match"
          submitting={submitting}
          error={error}
          onSubmit={onSubmit}
        />
      }
    >
      <label htmlFor={sportId} className={s.label}>Sport</label>
      <div className={x.select}>
        <select id={sportId} className={x.selectInput} value={draft.sport} onChange={(e) => setDraft((d) => withSport(d, e.target.value as Sport))}>
          {SPORTS.map((sport) => <option key={sport} value={sport}>{sport}</option>)}
        </select>
        <span className={x.selectHint} aria-hidden="true">
          Change <Icon name="chevronDown" size={16} strokeWidth={2.2} />
        </span>
      </div>

      <div className={s.section}>
        <div className={s.label}>When</div>
        <DayPicker label="Day" options={days} value={draft.slot.dayOffset} onChange={(dayOffset) => setDraft((d) => ({ ...d, slot: { ...d.slot, dayOffset } }))} />
        <div className={x.timeGap}>
          <TimeStepper
            label="Start time"
            minutes={draft.slot.minutes}
            text={formatMinutes(draft.slot.minutes)}
            step={MATCH_TIME_STEP}
            onChange={(minutes) => setDraft((d) => ({ ...d, slot: { ...d.slot, minutes } }))}
          />
        </div>
      </div>

      <div className={cx(s.section, s.panel, s.panelStack)}>
        <Stepper
          label="Players in total"
          unit="players"
          value={draft.playersTotal}
          min={MATCH_MIN_PLAYERS}
          max={MATCH_MAX_PLAYERS}
          onChange={(v) => setDraft((d) => withTotal(d, v))}
        />
        <Stepper
          label="Already have"
          hint="Including you"
          unit="already in"
          value={draft.playersAlreadyIn}
          min={1}
          max={draft.playersTotal - 1}
          onChange={(v) => setDraft((d) => ({ ...d, playersAlreadyIn: v }))}
        />
        <div className={x.need}>
          <span className={x.slots} role="img" aria-label={`${draft.playersAlreadyIn} of ${draft.playersTotal} players`}>
            {Array.from({ length: draft.playersTotal }, (_, i) => (
              <span key={i} className={i < draft.playersAlreadyIn ? x.slotIn : x.slot} />
            ))}
          </span>
          <span className={x.needText} aria-live="polite">Need {need}</span>
        </div>
      </div>
    </Sheet>
  );
}
