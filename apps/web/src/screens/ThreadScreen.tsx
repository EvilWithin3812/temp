import { useCallback, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import type { Post } from '@circle/shared';
import { Button, IconButton, Screen } from '../ui';
import { usePost, useReplies } from '../features/feed/hooks';
import { PostCard } from '../features/feed/PostCard';
import { PostMenu } from '../features/feed/PostMenu';
import { ReplyComposer } from '../features/feed/ReplyComposer';
import { ReplyList, type ReplyTarget } from '../features/feed/ReplyList';
import { buildReplyTree } from '../features/feed/replyTree';
import s from '../features/feed/Thread.module.css';

/**
 * A post and its replies, always Top first (no sort switch), flat under first-level replies
 * ("replying to …"). A first-level reply I just sent shows first until I leave, so I see it land.
 */
export function ThreadScreen() {
  const { postId = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [justSent, setJustSent] = useState<string | null>(null);
  const [target, setTarget] = useState<ReplyTarget | null>(null);
  const [menuPost, setMenuPost] = useState<Post | null>(null);
  const closeMenu = useCallback(() => setMenuPost(null), [setMenuPost]);
  const clearTarget = useCallback(() => setTarget(null), [setTarget]);

  const post = usePost(postId);
  const replies = useReplies(postId, 'top');
  const tree = useMemo(() => {
    const all = buildReplyTree(replies.data ?? []);
    const mine = all.find((n) => n.reply.id === justSent);
    return mine ? [mine, ...all.filter((n) => n !== mine)] : all;
  }, [replies.data, justSent]);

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
              // A fresh first-level reply has no upvotes yet; show it first so the student sees it.
              if (!reply.parentId) setJustSent(reply.id);
            }}
          />
        )}
      </div>

      <PostMenu post={menuPost} onClose={closeMenu} onRemoved={() => navigate('/', { replace: true })} />
    </Screen>
  );
}
