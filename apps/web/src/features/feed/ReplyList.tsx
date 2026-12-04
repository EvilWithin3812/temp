import { useCallback, useState } from 'react';
import type { PublicAuthor, Reply } from '@circle/shared';
import { ActionList, Button, Icon, IconButton, Sheet, useToast } from '../../ui';
import { timeAgo } from '../../lib/format';
import { AuthorTag, authorLabel } from './AuthorTag';
import { feedErrorText } from './feedErrors';
import { useRemoveReply, useSetReplyUpvote } from './hooks';
import type { ReplyNode } from './replyTree';
import s from './Thread.module.css';

const FAILED = "That didn't work. Try again.";

/** Who the next reply answers: the post (no target) or this reply. The server works out where it sits. */
export interface ReplyTarget {
  replyToId: string;
  label: string;
}

interface ReplyListProps {
  postId: string;
  tree: ReplyNode[];
  onReply: (target: ReplyTarget) => void;
}

/** "OP" for the anonymous original poster, otherwise what everyone sees ("Anonymous" or the enrollment number). */
export const whoLabel = ({ author, isOp }: { author: PublicAuthor; isOp: boolean }) =>
  isOp && author.kind === 'anonymous' ? 'OP' : authorLabel(author);

/**
 * Replies, flat under their first-level reply, each child saying who it answers. "Reply" on any
 * reply answers that reply. The ••• menu is only on my own replies: Delete reply, after a confirm.
 */
export function ReplyList({ postId, tree, onReply }: ReplyListProps) {
  const upvote = useSetReplyUpvote(postId);
  const remove = useRemoveReply(postId);
  const toast = useToast();
  const [menuFor, setMenuFor] = useState<Reply | null>(null);
  const [confirming, setConfirming] = useState<Reply | null>(null);
  const closeMenu = useCallback(() => setMenuFor(null), [setMenuFor]);
  const closeConfirm = useCallback(() => setConfirming(null), [setConfirming]);

  const confirmDelete = () => {
    if (!confirming) return;
    remove.mutate(confirming.id, {
      onSuccess: () => toast('Reply deleted'),
      onError: (err) => toast(feedErrorText(err, FAILED)),
      onSettled: closeConfirm,
    });
  };

  const item = (reply: Reply) => (
    <>
      <div className={s.who}>
        <AuthorTag author={reply.author} isOp={reply.isOp} variant="reply" />
        <time className={s.time} dateTime={reply.createdAt}>· {timeAgo(reply.createdAt)}</time>
      </div>
      {reply.replyingTo && <p className={s.replyingTo}>replying to {whoLabel(reply.replyingTo)}</p>}
      {reply.deleted ? (
        <p className={s.deleted}>deleted</p>
      ) : (
        <>
          <p className={s.body}>{reply.text}</p>
          <div className={s.actions}>
            <button
              type="button"
              className={s.small}
              aria-pressed={reply.upvotedByMe}
              aria-label={`Upvote reply, ${reply.upvotes}`}
              onClick={() => upvote.mutate(reply, { onError: (err) => toast(feedErrorText(err, "Couldn't upvote. Try again.")) })}
            >
              <Icon name="up" size={12} strokeWidth={2.6} />
              <span className={s.count}>{reply.upvotes}</span>
            </button>
            <button
              type="button"
              className={s.small}
              aria-label={`Reply to ${whoLabel(reply)}`}
              onClick={() => onReply({ replyToId: reply.id, label: whoLabel(reply) })}
            >
              Reply
            </button>
            {reply.isMine && (
              <IconButton icon="more" label="Reply options" iconSize={18} className={s.more} onClick={() => setMenuFor(reply)} />
            )}
          </div>
        </>
      )}
    </>
  );

  return (
    <>
      <ul className={s.replies} aria-label="Replies">
        {tree.map(({ reply, children }) => (
          <li key={reply.id} className={s.reply}>
            {item(reply)}
            {children.length > 0 && (
              <ul className={s.kids}>
                {children.map((kid) => (
                  <li key={kid.id} className={s.kid}>
                    {item(kid)}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>

      <Sheet open={menuFor !== null} title="Reply options" onClose={closeMenu}>
        <ActionList
          items={[
            {
              key: 'delete',
              label: 'Delete reply',
              danger: true,
              onSelect: () => {
                setConfirming(menuFor);
                closeMenu();
              },
            },
          ]}
        />
      </Sheet>

      <Sheet open={confirming !== null} title="Delete this reply?" showTitle onClose={closeConfirm}>
        <p className={s.confirmText}>It disappears from the thread. Replies under it stay.</p>
        <div className={s.confirmActions}>
          <Button block variant="danger" onClick={confirmDelete} disabled={remove.isPending} aria-busy={remove.isPending}>
            Delete
          </Button>
          <Button block variant="secondary" onClick={closeConfirm}>Cancel</Button>
        </div>
      </Sheet>
    </>
  );
}
