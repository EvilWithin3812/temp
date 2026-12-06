import { useId, useState } from 'react';
import { createReplyInput, POST_MAX_LENGTH, type Reply } from '@circle/shared';
import { IconButton, Switch, useToast } from '../../ui';
import { useMe } from '../session/hooks';
import { feedErrorText } from './feedErrors';
import { useCreateReply } from './hooks';
import { whoLabel, type ReplyTarget } from './ReplyList';
import s from './Thread.module.css';
import { signedName } from '../me/visibility';

interface ReplyComposerProps {
  postId: string;
  target: ReplyTarget | null;
  onClearTarget: () => void;
  onSent: (reply: Reply) => void;
}

/** "Replied as Anonymous. Only you know it's you." — taken from what the server says others see. */
function sentMessage(reply: Reply): string {
  if (reply.author.kind === 'named') return `Replied as ${reply.author.name}.`;
  return `Replied as ${whoLabel(reply)}. Only you know it's you.`;
}

/** Sticky reply box. Anonymous is on by default; turning it off warns before anything is sent. */
export function ReplyComposer({ postId, target, onClearTarget, onSent }: ReplyComposerProps) {
  const [draft, setDraft] = useState('');
  const [anonymous, setAnonymous] = useState(true);
  const me = useMe();
  const create = useCreateReply(postId);
  const toast = useToast();
  const inputId = useId();

  const parsed = createReplyInput.safeParse({ replyToId: target?.replyToId ?? null, text: draft, anonymous });
  const canSend = parsed.success && !create.isPending;

  const send = () => {
    if (!parsed.success || create.isPending) return;
    create.mutate(parsed.data, {
      onSuccess: (reply) => {
        setDraft('');
        onClearTarget();
        toast(sentMessage(reply));
        onSent(reply);
      },
      onError: (err) => toast(feedErrorText(err, "Couldn't send. Try again.")),
    });
  };

  return (
    <form
      className={s.composer}
      aria-label="Reply"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {target && (
        <div className={s.target}>
          <span className={s.targetText}>Replying to <strong>{target.label}</strong></span>
          <IconButton icon="close" label={`Cancel replying to ${target.label}`} iconSize={14} className={s.cancel} onClick={onClearTarget} />
        </div>
      )}
      {/* Staff and faculty always reply anonymously (only students can sign with their name). */}
      {me.data?.enrollment && (
        <Switch
          size="sm"
          label="Anonymous"
          hint={anonymous ? "Your name isn't shown" : undefined}
          checked={anonymous}
          onChange={setAnonymous}
        />
      )}
      {!anonymous && (
        <p className={s.warning} role="status">
          {me.data ? `Shown on this reply: ${signedName(me.data)}.` : 'Your first name will show on this reply.'}
        </p>
      )}
      <div className={s.box}>
        <label htmlFor={inputId} className="visually-hidden">Write a reply</label>
        <textarea
          id={inputId}
          className={s.input}
          rows={draft.length > 34 ? 3 : 1}
          value={draft}
          maxLength={POST_MAX_LENGTH}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={target ? `Reply to ${target.label}…` : 'Add a reply…'}
        />
        <IconButton type="submit" icon="up" label="Send reply" iconSize={18} className={s.send} disabled={!canSend} />
      </div>
    </form>
  );
}
