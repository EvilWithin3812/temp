import type { ReactNode } from 'react';
import { Button, Sheet } from '../../ui';
import s from './ConfirmSheet.module.css';

interface ConfirmSheetProps {
  title: string;
  text: ReactNode;
  /** The destructive button ("Leave ride", "Remove Dev"). */
  confirmLabel: string;
  /** The way out ("Stay", "Keep"). */
  cancelLabel: string;
  pending: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * The confirm step before leaving or removing someone from a ride or a game: what will happen, a
 * danger button and a way out. The callers own the mutation and the toast.
 */
export function ConfirmSheet({ title, text, confirmLabel, cancelLabel, pending, onConfirm, onClose }: ConfirmSheetProps) {
  return (
    <Sheet open title={title} showTitle onClose={onClose}>
      <p className={s.text}>{text}</p>
      <div className={s.actions}>
        <Button block variant="danger" onClick={onConfirm} disabled={pending} aria-busy={pending}>
          {confirmLabel}
        </Button>
        <Button block variant="secondary" onClick={onClose}>{cancelLabel}</Button>
      </div>
    </Sheet>
  );
}
