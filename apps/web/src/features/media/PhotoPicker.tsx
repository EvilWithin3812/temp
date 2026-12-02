import type { ReactNode, Ref } from 'react';
import { cx } from '../../lib/cx';
import { canRetry, type PhotoUpload } from './photoUploads';
import type { PhotoUploads } from './usePhotoUploads';
import s from './PhotoPicker.module.css';

/**
 * The hidden file input behind an "Add photo" button: open it with `ref.current.click()`.
 * Any image the browser offers (JPEG, PNG, HEIC, WebP…); several at once unless `multiple` is off.
 */
export function PhotoFileInput({ ref, onPick, multiple = true }: {
  ref: Ref<HTMLInputElement>;
  onPick: (files: File[]) => void;
  multiple?: boolean;
}) {
  return (
    <input
      ref={ref}
      type="file"
      accept="image/*"
      multiple={multiple}
      hidden
      aria-hidden="true"
      tabIndex={-1}
      data-testid="photo-input"
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = ''; // picking the same photo again still fires onChange
        if (files.length) onPick(files);
      }}
    />
  );
}

interface PhotoStripProps {
  uploads: PhotoUploads;
  /** Accessible name of the row, e.g. "Photos, 2 of 5". */
  label: string;
  /** Marks the first photo as the cover (Buy & Sell). */
  cover?: boolean;
  /** Called after a photo is removed, with how many are left. */
  onRemoved?: (left: number) => void;
  /** Shown before the thumbnails (e.g. Sell's "Add photos" tile). */
  children?: ReactNode;
  /** Extra class for the row, e.g. to sit inline instead of scrolling edge to edge. */
  className?: string;
}

/** Thumbnails of picked photos, each with remove ✕, its upload progress, and retry after a failure. */
export function PhotoStrip({ uploads, label, cover = false, onRemoved, children, className }: PhotoStripProps) {
  if (!children && uploads.items.length === 0) return null;
  return (
    <div className={cx(s.strip, className)} role="group" aria-label={label}>
      {children}
      {uploads.items.map((item, i) => (
        <Thumb
          key={item.key}
          item={item}
          index={i}
          cover={cover && i === 0}
          onRetry={() => uploads.retry(item.key)}
          onRemove={() => {
            uploads.remove(item.key);
            onRemoved?.(uploads.items.length - 1);
          }}
        />
      ))}
    </div>
  );
}

const STATUS_TEXT: Record<PhotoUpload['status'], string> = {
  shrinking: 'preparing',
  uploading: 'uploading',
  ready: 'ready',
  failed: 'failed',
};

function Thumb({ item, index, cover, onRetry, onRemove }: {
  item: PhotoUpload;
  index: number;
  cover: boolean;
  onRetry: () => void;
  onRemove: () => void;
}) {
  const n = index + 1;
  const preview = item.status === 'shrinking' ? undefined : item.preview;
  const busy = item.status === 'shrinking' || item.status === 'uploading';
  return (
    <div
      className={cx(s.tile, busy && s.busy, item.status === 'failed' && s.failed)}
      role="group"
      aria-label={`Photo ${n}, ${STATUS_TEXT[item.status]}`}
      aria-busy={busy}
    >
      {preview && <img className={s.img} src={preview} alt={`Photo ${n}`} />}
      {busy && <span className={s.spinner} aria-hidden="true" />}
      {item.status === 'uploading' && <span className={s.bar} style={{ width: `${Math.round(item.progress * 100)}%` }} aria-hidden="true" />}
      {cover && item.status === 'ready' && <span className={s.cover} aria-hidden="true">COVER</span>}
      {item.status === 'failed' && (
        <>
          <span className="visually-hidden" role="alert">{item.message}</span>
          {canRetry(item) ? (
            <button type="button" className={s.retry} aria-label={`Retry photo ${n}`} title={item.message} onClick={onRetry}>
              Retry
            </button>
          ) : (
            <span className={s.error} aria-hidden="true">Can't open</span>
          )}
        </>
      )}
      <button type="button" className={s.remove} aria-label={`Remove photo ${n}`} onClick={onRemove}>
        <span aria-hidden="true" className={s.removeDot}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </span>
      </button>
    </div>
  );
}
