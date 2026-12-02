import { useEffect, useState } from 'react';

/** Below this scroll position the bar is always full size. */
const TOP_ZONE = 24;
/** Ignore tiny scroll jitters (px). */
const JITTER = 6;

/**
 * Pill size, like Safari's toolbar: `expanded` at rest and near the top, `compact` while scrolling
 * down, back to `expanded` when scrolling up or reaching the top (Apple HIG: minimize on scroll,
 * never hide). Plain scroll events, so it works in every browser.
 */
export type PillSize = 'expanded' | 'compact';

export function useCompactOnScroll(): PillSize {
  const [size, setSize] = useState<PillSize>('expanded');
  useEffect(() => {
    let lastY = window.scrollY;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const y = window.scrollY;
        const delta = y - lastY;
        if (y <= TOP_ZONE) setSize('expanded');
        else if (delta > JITTER) setSize('compact');
        else if (delta < -JITTER) setSize('expanded');
        if (Math.abs(delta) > JITTER || y <= TOP_ZONE) lastY = y;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return size;
}
