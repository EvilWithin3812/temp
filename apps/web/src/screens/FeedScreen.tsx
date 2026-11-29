import { useCallback, useDeferredValue, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { Post } from '@circle/shared';
import { BigTitle, Button, EmptyState, Icon, IconButton, Logo, Screen, TopBar } from '../ui';
import { feedHeading, parseTopic, type FeedTopic } from '../features/feed/feedParams';
import { useFeed, useMarkNotificationsRead, useNotifications } from '../features/feed/hooks';
import { NotificationsPanel } from '../features/feed/NotificationsPanel';
import { PostCard, PostCardSkeleton } from '../features/feed/PostCard';
import { PostMenu } from '../features/feed/PostMenu';
import { TopicSheet } from '../features/feed/TopicSheet';
import s from '../features/feed/Feed.module.css';

/** At most one overlay is open at a time. */
type FeedOverlay = { kind: 'none' } | { kind: 'topics' } | { kind: 'notifications' } | { kind: 'post_menu'; post: Post };
const NONE: FeedOverlay = { kind: 'none' };

export function FeedScreen() {
  const [params, setParams] = useSearchParams();
  const topic = parseTopic(params.get('topic'));
  const q = params.get('q') ?? '';
  const [searchOpen, setSearchOpen] = useState(q !== '');
  const [overlay, setOverlay] = useState<FeedOverlay>(NONE);
  // Stable: sheets re-run their focus effect when onClose changes.
  const close = useCallback(() => setOverlay(NONE), [setOverlay]);

  const deferredQ = useDeferredValue(q.trim());
  const feed = useFeed({ topic, q: deferredQ || undefined });
  const notifications = useNotifications();
  const markRead = useMarkNotificationsRead();
  const unread = notifications.data?.filter((n) => !n.read).length ?? 0;
  const heading = feedHeading(topic);

  const setParam = (key: 'topic' | 'q', value: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  const toggleSearch = () => {
    if (searchOpen) setParam('q', null);
    setSearchOpen(!searchOpen);
  };

  const closeNotifications = () => {
    close();
    if (unread > 0) markRead.mutate();
  };

  return (
    <Screen>
      <header className={s.header}>
        <TopBar
          left={<Logo />}
          right={
            <span className={s.actions}>
              <IconButton icon="search" label="Search" aria-pressed={searchOpen} onClick={toggleSearch} />
              <IconButton
                icon="bell"
                label={unread > 0 ? `Notifications, ${unread} new` : 'Notifications'}
                badge={unread > 0}
                aria-expanded={overlay.kind === 'notifications'}
                aria-haspopup="dialog"
                onClick={() => (overlay.kind === 'notifications' ? closeNotifications() : setOverlay({ kind: 'notifications' }))}
              />
            </span>
          }
        />
        {overlay.kind === 'notifications' && (
          <NotificationsPanel notifications={notifications.data ?? []} onClose={closeNotifications} />
        )}

        <div className={s.titleBlock}>
          <BigTitle>{heading.title}</BigTitle>
          <button type="button" className={s.topicButton} aria-haspopup="dialog" onClick={() => setOverlay({ kind: 'topics' })}>
            {heading.sub}
            <span className="visually-hidden">, change topic</span>
            <Icon name="chevronDown" size={14} strokeWidth={2} />
          </button>
          {searchOpen && (
            <label className={s.search}>
              <Icon name="search" size={18} />
              <span className="visually-hidden">Search posts</span>
              <input
                className={s.searchInput}
                type="search"
                value={q}
                onChange={(e) => setParam('q', e.target.value)}
                placeholder="Search campus"
                autoFocus
              />
            </label>
          )}
        </div>
      </header>

      <main>
        {feed.isPending ? (
          <div className={s.list} aria-busy="true">
            <span className="visually-hidden" role="status">Loading posts</span>
            <PostCardSkeleton />
            <PostCardSkeleton />
          </div>
        ) : feed.isError ? (
          <div className={s.error} role="alert">
            Couldn't load posts.
            <Button variant="secondary" size="sm" onClick={() => void feed.refetch()}>Try again</Button>
          </div>
        ) : feed.data.length === 0 ? (
          <EmptyState>Quiet here. Nothing matches yet.</EmptyState>
        ) : (
          <ul className={s.list} aria-label="Posts">
            {feed.data.map((post) => (
              <li key={post.id}>
                <PostCard post={post} onMore={(p) => setOverlay({ kind: 'post_menu', post: p })} />
              </li>
            ))}
          </ul>
        )}
      </main>

      <TopicSheet
        open={overlay.kind === 'topics'}
        value={topic}
        onClose={close}
        onPick={(t: FeedTopic) => {
          setParam('topic', t === 'all' ? null : t);
          close();
        }}
      />
      <PostMenu post={overlay.kind === 'post_menu' ? overlay.post : null} onClose={close} />
    </Screen>
  );
}
