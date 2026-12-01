import type { Ref } from 'react';
import { cx } from '../../lib/cx';
import { clipLength } from '../../lib/format';
import { canRetryVideo, coverUrlOf, type VideoUpload } from './videoUpload';
import type { VideoUploadHandle } from './useVideoUpload';
import s from './PhotoPicker.module.css';

/** The hidden file input behind an "Add video" button: open it with `ref.current.click()`. One video. */
export function VideoFileInput({ ref, onPick }: { ref: Ref<HTMLInputElement>; onPick: (file: File) => void }) {
  return (
    <input
      ref={ref}
      type="file"
      accept="video/*"
      hidden
      aria-hidden="true"
      tabIndex={-1}
      data-testid="video-input"
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = ''; // picking the same video again still fires onChange
        if (file) onPick(file);
      }}
    />
  );
}

const STATUS_TEXT: Record<VideoUpload['status'], string> = {
  preparing: 'preparing',
  uploading: 'uploading',
  ready: 'ready',
  failed: 'failed',
};

/** The picked video: its cover once prepared, the length, progress, Retry after a failed upload, and remove ✕. */
export function VideoTile({ upload, onRemove }: { upload: VideoUploadHandle; onRemove: () => void }) {
  const { video } = upload;
  if (!video) return null;
  const cover = coverUrlOf(video);
  const busy = video.status === 'preparing' || video.status === 'uploading';
  const durationSec = video.status === 'ready' ? video.durationSec : video.status === 'preparing' ? undefined : video.files?.durationSec;
  return (
    <div className={s.strip}>
      <div
        className={cx(s.tile, s.videoTile, busy && s.busy, video.status === 'failed' && s.failed)}
        role="group"
        aria-label={`Video, ${STATUS_TEXT[video.status]}`}
        aria-busy={busy}
      >
        {cover && <img className={s.img} src={cover} alt="Video cover" />}
        {busy && <span className={s.spinner} aria-hidden="true" />}
        {busy && <span className={s.bar} style={{ width: `${Math.round(video.progress * 100)}%` }} aria-hidden="true" />}
        {durationSec !== undefined && video.status !== 'failed' && <span className={s.duration}>{clipLength(durationSec)}</span>}
        {video.status === 'failed' && (
          <>
            <span className="visually-hidden" role="alert">{video.message}</span>
            {canRetryVideo(video) ? (
              <button type="button" className={s.retry} title={video.message} aria-label="Retry video" onClick={upload.retry}>
                Retry
              </button>
            ) : (
              <span className={s.error} aria-hidden="true">{video.message}</span>
            )}
          </>
        )}
        <button type="button" className={s.remove} aria-label="Remove video" onClick={onRemove}>
          <span aria-hidden="true" className={s.removeDot}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </span>
        </button>
      </div>
    </div>
  );
}
