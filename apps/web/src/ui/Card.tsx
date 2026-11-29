import type { HTMLAttributes } from 'react';
import s from './Card.module.css';
import { cx } from '../lib/cx';

interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: 'article' | 'section' | 'div' | 'li';
  flush?: boolean;
}

export function Card({ as: Tag = 'article', flush, className, ...rest }: CardProps) {
  return <Tag className={cx(s.card, flush && s.flush, className)} {...rest} />;
}
