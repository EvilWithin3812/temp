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
}

export function IconButton({ icon, label, tone = 'plain', badge, iconSize = 22, className, type = 'button', ...rest }: IconButtonProps) {
  return (
    <button type={type} aria-label={label} className={cx(s.iconButton, tone !== 'plain' && s[tone], className)} {...rest}>
      <Icon name={icon} size={iconSize} strokeWidth={1.7} />
      {badge && <span className={s.badge} aria-hidden="true" />}
    </button>
  );
}
