import { Icon } from './Icon';
import s from './UpvotePill.module.css';

interface UpvotePillProps {
  count: number;
  pressed: boolean;
  onToggle: () => void;
  label?: string;
}

export function UpvotePill({ count, pressed, onToggle, label = 'Upvote' }: UpvotePillProps) {
  return (
    <button type="button" className={s.pill} aria-pressed={pressed} aria-label={`${label}, ${count}`} onClick={onToggle}>
      <Icon name="up" size={14} strokeWidth={2.4} />
      {count}
    </button>
  );
}
