import type { ButtonHTMLAttributes } from 'react';
import { Icon, type IconName } from './Icon';
import s from './IconButton.module.css';
import { cx } from '../lib/cx';

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  /** Required: icon-only controls must be named for screen readers. */
  label: string;
  tone?: 'plain' | 'filled' | 'card';
  badge?: boolean;
  iconSize?: number;
  /** A toggle (e.g. Save): sets aria-pressed and fills the icon while on. */
  pressed?: boolean;
}

export function IconButton({ icon, label, tone = 'plain', badge, iconSize = 22, pressed, className, type = 'button', ...rest }: IconButtonProps) {
  return (
    <button type={type} aria-label={label} aria-pressed={pressed} className={cx(s.iconButton, tone !== 'plain' && s[tone], className)} {...rest}>
      <Icon name={icon} size={iconSize} strokeWidth={1.7} fill={pressed ? 'currentColor' : 'none'} />
      {badge && <span className={s.badge} aria-hidden="true" />}
    </button>
  );
}
