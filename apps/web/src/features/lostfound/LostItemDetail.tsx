import { useState } from 'react';
import { useNavigate } from 'react-router';
import { LOST_ANSWER_MAX, type LostItem } from '@circle/shared';
import { Button, Sheet, TextField, useToast, VerifiedCheck } from '../../ui';
import { cx } from '../../lib/cx';
import { timeAgo } from '../../lib/format';
import { dmPath } from '../sports/hooks';
import { useContactPoster, useResolveLostItem } from './hooks';
import { LostPhoto } from './LostPhoto';
import { closedTag, kindLabel, lostAction, replyLabel, resolveLabel } from './view';
import s from './LostItemDetail.module.css';
import { authorDetail } from '../feed/AuthorTag';

/**
 * One Lost & Found post: photo, what, where, when, who (Anonymous or the first name) and the
 * one action that fits. Replies are private: they open a DM with the poster, never a public thread.
 */
export function LostItemDetail({ item }: { item: LostItem }) {
  const found = item.kind === 'found';
  const tag = closedTag(item);
  return (
    <>
      <div className={s.body}>
        {item.photoUrls[0] && (
          <div className={s.photo}>
            <LostPhoto photoUrl={item.photoUrls[0]} what={item.what} />
          </div>
        )}
        <div className={s.eyebrow}>
          <span className={cx(s.kind, found && s.kindFound)}>{kindLabel(item.kind)}</span>
          {tag && <span className={s.closed}>{tag}</span>}
        </div>
        <h1 className={s.heading}>{item.what}</h1>

        <dl className={s.facts}>
          <div className={s.fact}>
            <dt>{found ? 'Found at' : 'Lost at'}</dt>
            <dd>{item.where}</dd>
          </div>
          <div className={s.fact}>
            <dt>When</dt>
            <dd>{timeAgo(item.when)}</dd>
          </div>
          <div className={s.fact}>
            <dt>Posted by</dt>
            <dd>
              {item.author.kind === 'named' ? (
                <span className={s.author}>
                  <VerifiedCheck size={12} />
                  {[item.author.name, authorDetail(item.author)].filter(Boolean).join(' · ')}
                </span>
              ) : (
                'Anonymous'
              )}
            </dd>
          </div>
        </dl>

        {item.checkQuestion && (
          <p className={s.check}>
            {item.isMine
              ? `People who say it's theirs answer “${item.checkQuestion}” privately.`
              : 'The finder asks a check question. Your answer goes only to them.'}
          </p>
        )}
        <p className={s.disclaimer}>
          Replies are private: they open a chat with the poster. Meet somewhere public on campus to hand it over.
        </p>
      </div>

      <footer className={s.footer}>
        <LostActions item={item} />
      </footer>
    </>
  );
}

function LostActions({ item }: { item: LostItem }) {
  const navigate = useNavigate();
  const contact = useContactPoster();
  const [sheet, setSheet] = useState<'answer' | 'resolve' | null>(null);

  switch (lostAction(item)) {
    case 'mine':
      return item.status === 'open' ? (
        <>
          <Button block onClick={() => setSheet('resolve')}>{resolveLabel(item.kind)}</Button>
          <span className={s.hint}>Replies come to you in Plans → Messages</span>
          {sheet === 'resolve' && <ResolveSheet item={item} onClose={() => setSheet(null)} />}
        </>
      ) : (
        <Button block disabled>{item.status === 'resolved' ? 'Closed' : 'Expired'}</Button>
      );
    case 'open_chat':
      return (
        <Button block onClick={() => item.conversationId && navigate(dmPath(item.conversationId))}>
          Open chat
        </Button>
      );
    case 'reply': {
      const label = replyLabel(item.kind);
      return (
        <>
          <Button
            block
            disabled={contact.isPending}
            aria-busy={contact.isPending}
            onClick={() => (item.checkQuestion ? setSheet('answer') : void contact.start(item.id))}
          >
            {label}
          </Button>
          <span className={s.hint}>
            Opens a private chat with {item.author.kind === 'named' ? item.author.name : 'the poster (they stay anonymous)'}
          </span>
          {sheet === 'answer' && item.checkQuestion && (
            <AnswerSheet itemId={item.id} question={item.checkQuestion} title={label} onClose={() => setSheet(null)} />
          )}
        </>
      );
    }
    case 'closed':
      return <Button block disabled>{item.status === 'resolved' ? 'Already resolved' : 'This post expired'}</Button>;
  }
}

/** A found item's check question: the answer is sent privately as the first message. */
function AnswerSheet({ itemId, question, title, onClose }: { itemId: string; question: string; title: string; onClose: () => void }) {
  const [answer, setAnswer] = useState('');
  const contact = useContactPoster();
  const trimmed = answer.trim();
  const send = async () => {
    if (await contact.start(itemId, trimmed)) onClose();
  };
  return (
    <Sheet open title={title} showTitle onClose={onClose}>
      <p className={s.sheetText}>Only the finder sees your answer. It opens a private chat with them.</p>
      <TextField
        label={question}
        value={answer}
        maxLength={LOST_ANSWER_MAX}
        placeholder="Your answer"
        autoFocus
        onChange={(e) => setAnswer(e.target.value)}
      />
      <div className={s.sheetActions}>
        <Button block disabled={!trimmed || contact.isPending} aria-busy={contact.isPending} onClick={() => void send()}>
          Send answer
        </Button>
        <Button block variant="secondary" onClick={onClose}>Cancel</Button>
      </div>
    </Sheet>
  );
}

function ResolveSheet({ item, onClose }: { item: LostItem; onClose: () => void }) {
  const resolve = useResolveLostItem();
  const toast = useToast();
  const found = item.kind === 'found';
  const confirm = async () => {
    try {
      await resolve.mutateAsync(item.id);
      toast(found ? 'Marked as returned' : 'Glad you got it back');
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't close the post. Try again in a moment.");
    }
    onClose();
  };
  return (
    <Sheet open title={found ? 'Returned to its owner?' : 'Got it back?'} showTitle onClose={onClose}>
      <p className={s.sheetText}>
        The post shows as {found ? 'returned' : 'resolved'} for 3 days, then disappears. Nobody new can reply; your chats stay.
      </p>
      <div className={s.sheetActions}>
        <Button block onClick={() => void confirm()} disabled={resolve.isPending} aria-busy={resolve.isPending}>
          {resolveLabel(item.kind)}
        </Button>
        <Button block variant="secondary" onClick={onClose}>Not yet</Button>
      </div>
    </Sheet>
  );
}
