import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { Post } from '@circle/shared';
import { BigTitle, Button, EmptyState, IconButton, Screen, TopBar } from '../ui';
import { useMyPosts, useSavedPosts } from '../features/me/hooks';
import { PostCard, PostCardSkeleton } from '../features/feed/PostCard';
import { PostMenu } from '../features/feed/PostMenu';
import s from '../features/feed/Feed.module.css';

/** The two lists You opens as pages: my posts (`/you/posts`) and the posts I saved (`/you/saved`). */
export type YourPostsList = 'posts' | 'saved';

const PAGES: Record<YourPostsList, { title: string; subtitle: string; empty: string; useList: typeof useMyPosts }> = {
  posts: {
    title: 'Your posts',
    subtitle: 'Only you can see which anonymous posts are yours',
    empty: "You haven't posted yet.",
    useList: useMyPosts,
  },
  saved: {
    title: 'Saved',
    subtitle: 'Only you can see what you saved',
    empty: 'Nothing saved yet.',
    useList: useSavedPosts,
  },
};

export function YourPostsScreen({ list }: { list: YourPostsList }) {
  const page = PAGES[list];
  const posts = page.useList();
  const [menuPost, setMenuPost] = useState<Post | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  // Opened straight from a link there's nothing to go back to, so fall back to You.
  const back = () => (location.key === 'default' ? navigate('/you') : navigate(-1));

  return (
    <Screen nav={false}>
      <TopBar left={<IconButton icon="back" label="Back" tone="card" onClick={back} />} />
      <div className={s.titleBlock}>
        <BigTitle subtitle={page.subtitle}>{page.title}</BigTitle>
      </div>

      <main>
        {posts.isPending ? (
          <div className={s.list} aria-busy="true">
            <span className="visually-hidden" role="status">Loading posts</span>
            <PostCardSkeleton />
            <PostCardSkeleton />
          </div>
        ) : posts.isError ? (
          <div className={s.error} role="alert">
            Couldn't load posts.
            <Button variant="secondary" size="sm" onClick={() => void posts.refetch()}>Try again</Button>
          </div>
        ) : posts.data.length === 0 ? (
          <EmptyState>{page.empty}</EmptyState>
        ) : (
          <ul className={s.list} aria-label={page.title}>
            {posts.data.map((post) => (
              <li key={post.id}>
                <PostCard post={post} onMore={setMenuPost} />
              </li>
            ))}
          </ul>
        )}
      </main>

      <PostMenu post={menuPost} onClose={() => setMenuPost(null)} />
    </Screen>
  );
}
