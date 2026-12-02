import { useEffect, useEffectEvent, useRef } from 'react';
import { Link } from 'react-router';
import type { Notification } from '@circle/shared';
import { cx } from '../../lib/cx';
import { timeAgo } from '../../lib/format';
import { Icon } from '../../ui';
import { NOTIFICATION_ICON } from './notificationIcon';
import s from './Feed.module.css';

interface NotificationsPanelProps {
  notifications: Notification[];
  onClose: () => void;
}

/**
 * Dropdown under the Feed bell. Escape or tapping outside closes it; links navigate. Title and body
 * come from the server as they are (it never names who did it); the icon shows the kind.
 */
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
    // The feed behind stays still while the panel is open (like Sheet); only the list scrolls.
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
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
                  <span className={cx(s.noteIcon, !n.read && s.unread)}>
                    <Icon name={NOTIFICATION_ICON[n.kind]} size={16} strokeWidth={1.8} />
                  </span>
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
