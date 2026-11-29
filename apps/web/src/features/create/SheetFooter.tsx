import type { ReactNode } from 'react';
import { Button } from '../../ui';
import type { DraftCheck } from './draft';
import s from './CreateSheet.module.css';

interface SheetFooterProps {
  summary: string;
  check: DraftCheck<unknown>;
  /** Label once everything is filled in ("Post ride"). */
  cta: string;
  submitting: boolean;
  error: string | null;
  onSubmit: () => void;
  note?: ReactNode;
}

/**
 * Footer shared by every create sheet: a live summary line and a primary button that names
 * whatever is still missing, disabled until the draft is valid.
 */
export function SheetFooter({ summary, check, cta, submitting, error, onSubmit, note }: SheetFooterProps) {
  const label = submitting ? 'Posting…' : check.ok ? cta : check.missing;
  return (
    <>
      <div className={s.summary} aria-live="polite">{summary}</div>
      <Button block className={s.primary} disabled={!check.ok || submitting} aria-busy={submitting} onClick={onSubmit}>
        {label}
      </Button>
      {error && <div role="alert" className={s.error}>{error}</div>}
      {note && <div className={s.footNote}>{note}</div>}
    </>
  );
}
