import { Link } from 'react-router';
import { flairLabel, type Post } from '@circle/shared';
import { Card, Icon, IconButton, UpvotePill, useToast } from '../../ui';
import { plural, timeAgo } from '../../lib/format';
import { AuthorTag } from './AuthorTag';
import { feedErrorText } from './feedErrors';
import { useSetSaved, useSetUpvote } from './hooks';
import { PollBlock } from './PollBlock';
import { PostMedia } from './PostMedia';
import { useSharePost } from './sharePost';
import s from './PostCard.module.css';

interface PostCardProps {
  post: Post;
  /** `feed`: text links to the thread. `detail`: the thread's headline post, author marked OP. */
  variant?: 'feed' | 'detail';
  /** Opens the ••• menu (Delete), shown on my own posts only. */
  onMore: (post: Post) => void;
}

export function PostCard({ post, variant = 'feed', onMore }: PostCardProps) {
  const upvote = useSetUpvote();
  const setSaved = useSetSaved();
  const toast = useToast();
  const share = useSharePost();
  const toggleSaved = () => {
    const saved = !post.savedByMe;
    setSaved.mutate(
      { postId: post.id, saved },
      {
        onSuccess: () => toast(saved ? 'Saved' : 'Removed from saved'),
        onError: (err) => toast(feedErrorText(err, "That didn't work. Try again.")),
      },
    );
  };
  const href = `/post/${post.id}`;
  const detail = variant === 'detail';
  const replies = plural(post.replyCount, 'reply', 'replies');

  return (
    <Card className={s.card} aria-labelledby={`post-${post.id}`}>
      <div className={s.meta}>
        <span className={s.flair}>{flairLabel(post.flair)}</span>
        <span className={s.sep} aria-hidden="true" />
        <time className={s.time} dateTime={post.createdAt}>{timeAgo(post.createdAt)}</time>
        <span className={s.actions}>
          <IconButton icon="share" label="Share post" iconSize={20} className={s.share} onClick={() => void share(post.id)} />
          <IconButton icon="bookmark" label="Save post" pressed={post.savedByMe} iconSize={20} className={s.save} onClick={toggleSaved} />
          {post.isMine && <IconButton icon="more" label="Post options" iconSize={20} className={s.more} onClick={() => onMore(post)} />}
        </span>
      </div>

      {detail ? (
        <h1 id={`post-${post.id}`} className={s.headline}>{post.text}</h1>
      ) : (
        <Link id={`post-${post.id}`} to={href} className={s.text}>{post.text}</Link>
      )}

      {post.media ? (
        <PostMedia media={post.media} />
      ) : post.imageLabel && (
        <div role="img" aria-label={`Photo: ${post.imageLabel}`} className={s.image}>
          <span aria-hidden="true">{post.imageLabel}</span>
        </div>
      )}

      {post.poll && <PollBlock postId={post.id} poll={post.poll} />}

      <div className={s.foot}>
        <span className={s.author}>
          <AuthorTag author={post.author} isOp={detail} />
        </span>
        {detail ? (
          <span className={s.replyCount}>{replies}</span>
        ) : (
          <Link to={href} className={s.replies} aria-label={replies}>
            <Icon name="reply" size={17} />
            {post.replyCount}
          </Link>
        )}
        <UpvotePill
          count={post.upvotes}
          pressed={post.upvotedByMe}
          label={detail ? 'Upvote post' : 'Upvote'}
          onToggle={() => upvote.mutate(post, { onError: (err) => toast(feedErrorText(err, "Couldn't upvote. Try again.")) })}
        />
      </div>
    </Card>
  );
}

/** Quiet placeholder while the feed loads. */
export function PostCardSkeleton() {
  return (
    <Card className={s.card} aria-hidden="true">
      <div className={s.skelLine} style={{ width: '30%' }} />
      <div className={s.skelLine} style={{ width: '92%' }} />
      <div className={s.skelLine} style={{ width: '64%' }} />
    </Card>
  );
}
