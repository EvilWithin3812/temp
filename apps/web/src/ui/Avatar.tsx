import { Icon } from './Icon';
import s from './Avatar.module.css';

interface AvatarProps {
  /** First name (or full name); the circle shows its first letter(s). */
  name: string;
  /** Anonymous people show a mask, never letters. */
  anonymous?: boolean;
  size?: number;
}

/** Initials in a circle, or a mask for anonymous people. Circle has no profile photos (decision 27). */
export function Avatar({ name, anonymous = false, size = 40 }: AvatarProps) {
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
  return (
    <span className={s.avatar} style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }} aria-hidden="true">
      {anonymous || !letters ? <Icon name="mask" size={Math.round(size * 0.48)} /> : letters}
    </span>
  );
}
