import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { PostMedia as Media } from '@circle/shared';
import { Icon } from '../../ui';
import { cx } from '../../lib/cx';
import s from './PostMedia.module.css';

/** A post's photos or video (display only; tapping a photo does nothing yet). */
export function PostMedia({ media }: { media: Media }) {
  return media.kind === 'photos' ? <Photos photos={media.photos} /> : <Video {...media} />;
}

type Photo = Extract<Media, { kind: 'photos' }>['photos'][number];

function PhotoImg({ photo }: { photo: Photo }) {
  return <img className={s.fill} src={photo.url} alt={photo.alt} loading="lazy" decoding="async" draggable={false} />;
}

/**
 * One photo, or a swipeable strip (CSS scroll-snap). The current photo follows the scroll
 * position; arrow keys move one photo when the strip has focus.
 */
function Photos({ photos }: { photos: Photo[] }) {
  const stripRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const count = photos.length;
  const first = photos[0];

  if (count === 1 && first) {
    return (
      <div className={s.frame}>
        <PhotoImg photo={first} />
      </div>
    );
  }

  const clamp = (i: number) => Math.min(count - 1, Math.max(0, i));
  const onScroll = () => {
    const el = stripRef.current;
    if (el && el.clientWidth > 0) setIndex(clamp(Math.round(el.scrollLeft / el.clientWidth)));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = clamp(index + step);
    setIndex(next);
    const el = stripRef.current;
    if (el) el.scrollLeft = next * el.clientWidth;
  };

  return (
    <div className={s.photos}>
      <div className={s.frame}>
        <div
          ref={stripRef}
          className={s.strip}
          role="group"
          aria-label={`Photos, ${index + 1} of ${count}`}
          tabIndex={0}
          onScroll={onScroll}
          onKeyDown={onKeyDown}
        >
          {photos.map((photo, i) => (
            <div key={i} className={s.slide}>
              <PhotoImg photo={photo} />
            </div>
          ))}
        </div>
        <span className={cx(s.pill, s.counter)} aria-hidden="true">{`${index + 1}/${count}`}</span>
      </div>
      <div className={s.dots} aria-hidden="true">
        {photos.map((_, i) => (
          <span key={i} className={cx(s.dot, i === index && s.dotOn)} />
        ))}
      </div>
    </div>
  );
}

/** "0:06", "1:23" */
function duration(sec: number): string {
  const total = Math.round(sec);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

const prefersReducedMotion = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** play() rejects when the browser blocks it (and is missing in jsdom); the play button then stays. */
const play = (video: HTMLVideoElement) => {
  Promise.resolve()
    .then(() => video.play())
    .catch(() => undefined);
};

/**
 * Video playback, owned here: `paused` ⇄ `playing`, mirrored from the element's own play/pause
 * events. Autoplays muted while at least 60% is on screen and pauses when it leaves. Tapping the
 * video pauses or plays it (so it can always be stopped); the pill toggles sound. With reduced
 * motion it never autoplays: tap or the play button starts it.
 */
type Playback = 'paused' | 'playing';
type Sound = 'off' | 'on';

function Video({ url, posterUrl, durationSec, alt }: Extract<Media, { kind: 'video' }>) {
  const ref = useRef<HTMLVideoElement>(null);
  const [reducedMotion] = useState(prefersReducedMotion);
  const [playback, setPlayback] = useState<Playback>('paused');
  const [sound, setSound] = useState<Sound>('off');

  useEffect(() => {
    const video = ref.current;
    if (!video || reducedMotion || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.intersectionRatio >= 0.6) play(video);
          else video.pause();
        }
      },
      { threshold: 0.6 },
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, [reducedMotion]);

  const toggleSound = () => setSound((v) => (v === 'off' ? 'on' : 'off'));
  const togglePlayback = () => {
    const video = ref.current;
    if (!video) return;
    if (playback === 'paused') play(video);
    else video.pause();
  };

  return (
    <div className={s.frame}>
      <video
        ref={ref}
        className={s.fill}
        src={url}
        poster={posterUrl}
        aria-label={alt}
        playsInline
        muted={sound === 'off'}
        loop
        preload="metadata"
        onPlay={() => setPlayback('playing')}
        onPause={() => setPlayback('paused')}
        onClick={togglePlayback}
      />
      {playback === 'paused' && (
        <button type="button" className={s.play} aria-label="Play video" onClick={() => ref.current && play(ref.current)}>
          <Icon name="play" size={26} fill="currentColor" />
        </button>
      )}
      <button
        type="button"
        className={s.sound}
        aria-label={sound === 'off' ? 'Turn sound on' : 'Turn sound off'}
        onClick={toggleSound}
      >
        <span className={s.soundPill}>
          <Icon name={sound === 'off' ? 'volumeOff' : 'volume'} size={16} />
        </span>
      </button>
      <span className={cx(s.pill, s.duration)}>{duration(durationSec)}</span>
    </div>
  );
}
