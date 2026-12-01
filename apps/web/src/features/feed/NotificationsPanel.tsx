import { useEffect, useEffectEvent, useRef } from 'react';
import { Link } from 'react-router';
import type { Notification } from '@circle/shared';
import { cx } from '../../lib/cx';
import { timeAgo } from '../../lib/format';
import s from './Feed.module.css';

interface NotificationsPanelProps {
  notifications: Notification[];
  onClose: () => void;
}

/** Dropdown under the Feed bell. Escape or tapping outside closes it; links navigate. */
export function NotificationsPanel({ notifications, onClose }: NotificationsPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onEscape = useEffectEvent(() => onClose());

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onEscape();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, []);

  return (
    <>
      <button type="button" className={s.scrim} aria-label="Close notifications" tabIndex={-1} onClick={onClose} />
      <div ref={panelRef} role="dialog" aria-label="Notifications" tabIndex={-1} className={s.panel}>
        <h2 className={s.panelTitle}>Notifications</h2>
        {notifications.length === 0 ? (
          <p className={s.noteEmpty}>Nothing new.</p>
        ) : (
          <ul className={s.notes}>
            {notifications.map((n) => (
              <li key={n.id}>
                <Link to={n.href} className={s.note} onClick={onClose}>
                  <span className={cx(s.noteDot, !n.read && s.unread)} aria-hidden="true" />
                  <span className={s.noteText}>
                    <span className={s.noteTitle}>
                      {n.title}
                      {!n.read && <span className="visually-hidden"> (new)</span>}
                    </span>
                    <span className={s.noteBody}>{n.body}</span>
                    <time className={s.noteTime} dateTime={n.createdAt}>{timeAgo(n.createdAt)}</time>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
