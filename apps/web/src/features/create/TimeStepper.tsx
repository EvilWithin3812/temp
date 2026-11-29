import { Icon } from '../../ui';
import { clampMinutes, MINUTES_PER_DAY } from './schedule';
import s from './CreateSheet.module.css';

interface TimeStepperProps {
  /** Accessible name for the time readout, e.g. "Departure". */
  label: string;
  minutes: number;
  /** What to show for `minutes` ("5:30–6:00 AM"). */
  text: string;
  step: number;
  onChange: (minutes: number) => void;
}

/** A big time readout with Earlier / Later steps. Stays within one day. */
export function TimeStepper({ label, minutes, text, step, onChange }: TimeStepperProps) {
  return (
    <div className={s.time}>
      <span className={s.timeText} aria-live="polite">
        <span className="visually-hidden">{label}: </span>
        {text}
      </span>
      <button
        type="button"
        className={s.timeBtn}
        aria-label={`Earlier by ${step} minutes`}
        disabled={minutes - step < 0}
        onClick={() => onChange(clampMinutes(minutes - step))}
      >
        <Icon name="minus" size={16} strokeWidth={2.4} />
      </button>
      <button
        type="button"
        className={s.timeBtn}
        aria-label={`Later by ${step} minutes`}
        disabled={minutes + step >= MINUTES_PER_DAY}
        onClick={() => onChange(clampMinutes(minutes + step))}
      >
        <Icon name="plus" size={16} strokeWidth={2.4} />
      </button>
    </div>
  );
}
