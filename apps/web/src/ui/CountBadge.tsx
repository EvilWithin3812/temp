import s from './CountBadge.module.css';
import { cx } from '../lib/cx';

/** Cobalt unread count ("2"). Grey when the thread is muted. Renders nothing at 0. */
export function CountBadge({ count, muted }: { count: number; muted?: boolean }) {
  if (count <= 0) return null;
  return <span className={cx(s.badge, muted && s.muted)} aria-label={`${count} unread`}>{count}</span>;
}
