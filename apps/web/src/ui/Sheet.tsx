import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import s from './Sheet.module.css';
import { cx } from '../lib/cx';

interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** Accessible name. Shown as the header title for `full` sheets. */
  title: string;
  /** `full`: create flows with Cancel header and footer. `auto`: menus and pickers. */
  variant?: 'full' | 'auto';
  /** Show the title as a large heading on `auto` sheets. */
  showTitle?: boolean;
  closeLabel?: string;
  footer?: ReactNode;
  children: ReactNode;
}

/** Bottom sheet with grabber. Escape or tapping the scrim closes it; focus returns to the opener. */
export function Sheet({ open, onClose, title, variant = 'auto', showTitle, closeLabel = 'Cancel', footer, children }: SheetProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  // Latest onClose without re-running the open effect (which moves focus) when the prop changes.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className={s.layer}>
      <button type="button" className={s.scrim} aria-label="Close" tabIndex={-1} onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cx(s.sheet, variant === 'full' && s.full)}
      >
        <div className={s.grabber} aria-hidden="true"><span /></div>
        {variant === 'full' ? (
          <header className={s.header}>
            <button type="button" className={s.headerLeft} onClick={onClose}>{closeLabel}</button>
            <h1 className={s.title}>{title}</h1>
            <span />
          </header>
        ) : (
          showTitle && <h2 className={s.plainTitle}>{title}</h2>
        )}
        <div className={s.body}>{children}</div>
        {footer && <footer className={s.footer}>{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
