import type { ButtonHTMLAttributes } from 'react';
import s from './Button.module.css';
import { cx } from '../lib/cx';

export type ButtonVariant = 'primary' | 'ink' | 'secondary' | 'ghost' | 'danger';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'lg' | 'md' | 'sm';
  block?: boolean;
}

export function Button({ variant = 'primary', size = 'lg', block, className, type = 'button', ...rest }: ButtonProps) {
  return <button type={type} className={cx(s.button, s[variant], s[size], block && s.block, className)} {...rest} />;
}
