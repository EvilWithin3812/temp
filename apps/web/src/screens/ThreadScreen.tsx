import { useCallback, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import type { Post } from '@circle/shared';
import type { ReplySort } from '../api';
import { Button, IconButton, Screen, Segmented } from '../ui';
import { usePost, useReplies } from '../features/feed/hooks';
import { PostCard } from '../features/feed/PostCard';
import { PostMenu } from '../features/feed/PostMenu';
import { ReplyComposer } from '../features/feed/ReplyComposer';
import { ReplyList, type ReplyTarget } from '../features/feed/ReplyList';
import { buildReplyTree } from '../features/feed/replyTree';
import s from '../features/feed/Thread.module.css';

const SORTS = [
  { value: 'top', label: 'Top' },
  { value: 'newest', label: 'Newest' },
] as const;

/** A post and its replies: Top/Newest, flat under first-level replies ("replying to …"), per-thread Anon labels. */
export function ThreadScreen() {
  const { postId = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [sort, setSort] = useState<ReplySort>('top');
  const [target, setTarget] = useState<ReplyTarget | null>(null);
  const [menuPost, setMenuPost] = useState<Post | null>(null);
  const closeMenu = useCallback(() => setMenuPost(null), [setMenuPost]);
  const clearTarget = useCallback(() => setTarget(null), [setTarget]);

  const post = usePost(postId);
  const replies = useReplies(postId, sort);
  const tree = useMemo(() => buildReplyTree(replies.data ?? []), [replies.data]);

  // Go back if we came from inside the app, otherwise to the feed.
  const back = () => (location.key !== 'default' ? navigate(-1) : navigate('/'));

  return (
    <Screen nav={false}>
      <div className={s.page}>
        <div className={s.content}>
          <header className={s.header}>
            <IconButton icon="back" label="Back" tone="card" onClick={back} />
          </header>

          {post.isPending ? (
            <p className={s.state} role="status">Loading…</p>
          ) : post.isError ? (
            <div className={s.state} role="alert">
              {post.error.message || "Couldn't load this post."}
              <Button variant="secondary" size="sm" onClick={() => navigate('/')}>Back to feed</Button>
            </div>
          ) : (
            <>
              <PostCard post={post.data} variant="detail" onMore={setMenuPost} />
              <div className={s.sort}>
                <Segmented label="Sort replies" options={SORTS} value={sort} onChange={setSort} />
              </div>
              <p className={s.explainer}>Anonymous people get a label that stays the same in this thread only.</p>
              {replies.isError ? (
                <p className={s.noReplies} role="alert">Couldn't load replies.</p>
              ) : replies.data && tree.length === 0 ? (
                <p className={s.noReplies}>No replies yet. Start it off.</p>
              ) : (
                <ReplyList postId={postId} tree={tree} onReply={setTarget} />
              )}
            </>
          )}
        </div>

        {post.isSuccess && (
          <ReplyComposer
            postId={postId}
            target={target}
            onClearTarget={clearTarget}
            onSent={(reply) => {
              // A fresh first-level reply has no upvotes yet; show it where the student will see it.
              if (!reply.parentId) setSort('newest');
            }}
          />
        )}
      </div>

      <PostMenu post={menuPost} onClose={closeMenu} onRemoved={() => navigate('/', { replace: true })} />
    </Screen>
  );
}
