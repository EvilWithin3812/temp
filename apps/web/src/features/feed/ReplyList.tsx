import { useCallback, useState } from 'react';
import type { Reply } from '@circle/shared';
import { ActionList, Icon, IconButton, Sheet, useToast } from '../../ui';
import { timeAgo } from '../../lib/format';
import { AuthorTag, authorLabel } from './AuthorTag';
import { useReportReply, useToggleReplyUpvote } from './hooks';
import type { ReplyNode } from './replyTree';
import s from './Thread.module.css';

/** Who the next reply answers. Replies attach to the top-level reply (one level of nesting). */
export interface ReplyTarget {
  parentId: string;
  label: string;
}

interface ReplyListProps {
  postId: string;
  tree: ReplyNode[];
  onReply: (target: ReplyTarget) => void;
}

/** "OP" for the anonymous original poster, otherwise the label everyone sees. */
export const targetLabel = (reply: Reply) => (reply.isOp && reply.author.kind === 'anonymous' ? 'OP' : authorLabel(reply.author));

export function ReplyList({ postId, tree, onReply }: ReplyListProps) {
  const upvote = useToggleReplyUpvote(postId);
  const report = useReportReply(postId);
  const toast = useToast();
  const [menuFor, setMenuFor] = useState<Reply | null>(null);
  const closeMenu = useCallback(() => setMenuFor(null), [setMenuFor]);

  const item = (reply: Reply, parentId: string) => (
    <>
      <div className={s.who}>
        <AuthorTag author={reply.author} isOp={reply.isOp} variant="reply" />
        <time className={s.time} dateTime={reply.createdAt}>· {timeAgo(reply.createdAt)}</time>
      </div>
      <p className={s.body}>{reply.text}</p>
      <div className={s.actions}>
        <button
          type="button"
          className={s.small}
          aria-pressed={reply.upvotedByMe}
          aria-label={`Upvote reply, ${reply.upvotes}`}
          onClick={() => upvote.mutate(reply.id, { onError: () => toast("Couldn't upvote. Try again.") })}
        >
          <Icon name="up" size={12} strokeWidth={2.6} />
          <span className={s.count}>{reply.upvotes}</span>
        </button>
        <button
          type="button"
          className={s.small}
          aria-label={`Reply to ${targetLabel(reply)}`}
          onClick={() => onReply({ parentId, label: targetLabel(reply) })}
        >
          Reply
        </button>
        <IconButton icon="more" label="Reply options" iconSize={18} className={s.more} onClick={() => setMenuFor(reply)} />
      </div>
    </>
  );

  return (
    <>
      <ul className={s.replies} aria-label="Replies">
        {tree.map(({ reply, children }) => (
          <li key={reply.id} className={s.reply}>
            {item(reply, reply.id)}
            {children.length > 0 && (
              <ul className={s.kids}>
                {children.map((kid) => (
                  <li key={kid.id} className={s.kid}>
                    {item(kid, reply.id)}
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
              key: 'report',
              label: 'Report reply',
              danger: true,
              onSelect: () => {
                if (!menuFor) return;
                const id = menuFor.id;
                closeMenu();
                report.mutate(id, {
                  onSuccess: () => toast("Reported. Moderators won't see who wrote it."),
                  onError: () => toast("That didn't work. Try again."),
                });
              },
            },
          ]}
        />
      </Sheet>
    </>
  );
}
