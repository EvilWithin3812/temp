import { useCallback, useDeferredValue, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { FeedSort, Post } from '@circle/shared';
import { BigTitle, Button, EmptyState, Icon, IconButton, Logo, Screen, Segmented, TopBar } from '../ui';
import { feedHeading, parseFlair, parseSort, type FeedFlair } from '../features/feed/feedParams';
import { useFeed, useMarkNotificationsRead, useNewPosts, useNotifications } from '../features/feed/hooks';
import { NotificationsPanel } from '../features/feed/NotificationsPanel';
import { PostCard, PostCardSkeleton } from '../features/feed/PostCard';
import { PostMenu } from '../features/feed/PostMenu';
import { FlairSheet } from '../features/feed/FlairSheet';
import { LoadMore } from '../features/feed/LoadMore';
import { NewPostsPill } from '../features/feed/NewPostsPill';
import s from '../features/feed/Feed.module.css';

/** At most one overlay is open at a time. */
type FeedOverlay = { kind: 'none' } | { kind: 'flairs' } | { kind: 'notifications' } | { kind: 'post_menu'; post: Post };
const NONE: FeedOverlay = { kind: 'none' };
const SORT_OPTIONS = [
  { value: 'hot', label: 'Hot' },
  { value: 'new', label: 'New' },
] as const;

export function FeedScreen() {
  const [params, setParams] = useSearchParams();
  const sort = parseSort(params.get('sort'));
  const flair = parseFlair(params.get('flair'));
  const q = params.get('q') ?? '';
  const [searchOpen, setSearchOpen] = useState(q !== '');
  const [overlay, setOverlay] = useState<FeedOverlay>(NONE);
  // Stable: sheets re-run their focus effect when onClose changes.
  const close = useCallback(() => setOverlay(NONE), [setOverlay]);

  const deferredQ = useDeferredValue(q.trim());
  const query = { sort, flair, q: deferredQ || undefined };
  const feed = useFeed(query);
  // Hot order can shift between pages (an upvote removed), so the same post may come twice.
  const posts = feed.data && uniqueById(feed.data.pages.flatMap((page) => page.posts));
  const newPosts = useNewPosts(query, feed.data?.pages[0]?.asOf);
  const notifications = useNotifications();
  const markRead = useMarkNotificationsRead();
  const unread = notifications.data?.filter((n) => !n.read).length ?? 0;
  const heading = feedHeading(flair);

  const setParam = (key: 'sort' | 'flair' | 'q', value: string | null) =>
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

  const showNewPosts = () => {
    newPosts.show();
    window.scrollTo({ top: 0 });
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
          <div className={s.sort}>
            <Segmented<FeedSort>
              label="Sort posts"
              compact
              options={SORT_OPTIONS}
              value={sort}
              onChange={(next) => setParam('sort', next === 'hot' ? null : next)}
            />
          </div>
          <button type="button" className={s.flairButton} aria-haspopup="dialog" onClick={() => setOverlay({ kind: 'flairs' })}>
            {heading.sub}
            <span className="visually-hidden">, change flair</span>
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
        <NewPostsPill count={newPosts.count} onShow={showNewPosts} />
        {feed.isPending ? (
          <div className={s.list} aria-busy="true">
            <span className="visually-hidden" role="status">Loading posts</span>
            <PostCardSkeleton />
            <PostCardSkeleton />
          </div>
        ) : !posts ? (
          <div className={s.error} role="alert">
            Couldn't load posts.
            <Button variant="secondary" size="sm" onClick={() => void feed.refetch()}>Try again</Button>
          </div>
        ) : posts.length === 0 ? (
          <EmptyState>Quiet here. Nothing matches yet.</EmptyState>
        ) : (
          <>
            <ul className={s.list} aria-label="Posts">
              {posts.map((post) => (
                <li key={post.id}>
                  <PostCard post={post} onMore={(p) => setOverlay({ kind: 'post_menu', post: p })} />
                </li>
              ))}
            </ul>
            {feed.hasNextPage && <LoadMore loading={feed.isFetchingNextPage} onLoad={() => void feed.fetchNextPage()} />}
          </>
        )}
      </main>

      <FlairSheet
        open={overlay.kind === 'flairs'}
        value={flair}
        onClose={close}
        onPick={(t: FeedFlair) => {
          setParam('flair', t === 'all' ? null : t);
          close();
        }}
      />
      <PostMenu post={overlay.kind === 'post_menu' ? overlay.post : null} onClose={close} />
    </Screen>
  );
}

function uniqueById(posts: Post[]): Post[] {
  const seen = new Set<string>();
  return posts.filter((p) => !seen.has(p.id) && seen.add(p.id));
}
