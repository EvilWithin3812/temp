import { useEffect, useRef } from 'react';
import { Button } from '../../ui';
import s from './Feed.module.css';

interface LoadMoreProps {
  loading: boolean;
  onLoad: () => void;
}

/**
 * The end of a paged list. Loads the next page by itself when it scrolls near the screen; the
 * button stays for keyboards and screen readers (and browsers without IntersectionObserver).
 */
export function LoadMore({ loading, onLoad }: LoadMoreProps) {
  const ref = useRef<HTMLDivElement>(null);
  const onLoadRef = useRef(onLoad);
  useEffect(() => {
    onLoadRef.current = onLoad;
  }, [onLoad]);

  // Re-observed after every load: if the end is still on screen (a short page), it loads again.
  useEffect(() => {
    const el = ref.current;
    if (loading || !el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onLoadRef.current();
      },
      { rootMargin: '400px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [loading]);

  return (
    <div ref={ref} className={s.loadMore}>
      <Button variant="secondary" size="sm" disabled={loading} onClick={onLoad}>
        {loading ? 'Loading…' : 'Load more posts'}
      </Button>
    </div>
  );
}
