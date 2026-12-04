import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { DM_MAX_LENGTH } from '@circle/shared';
import { useConversation, useDmMessages, useSendDm } from '../features/messages/hooks';
import { SubjectStrip } from '../features/messages/SubjectStrip';
import { dmIntro, readOnlyNotice } from '../features/messages/view';
import { groupMessages } from '../features/plans/groupMessages';
import { RequestBanner } from '../features/sports/RequestBanner';
import { EmptyState, Icon, Screen, useToast, VerifiedCheck } from '../ui';
import { dayLabel } from '../lib/format';
import { cx } from '../lib/cx';
import s from './DmScreen.module.css';

const BACK = '/plans?tab=messages';
/** Show how much room is left only when it's getting close. */
const COUNTER_FROM = DM_MAX_LENGTH - 100;

/**
 * DM: one-to-one, about one listing (buyer ⇄ seller), one match (player ⇄ organizer) or one ride
 * (rider ⇄ owner). Buy & Sell shows the other side's first name and enrollment number; Sports and
 * Rides show the first name only. Never the email. Match and ride DMs also carry the join / seat
 * request. A ride DM goes read-only (`canReply`) once the ride isn't open and the rider isn't in it.
 * Polls while open, so seats and requests update live. A ride's group chat is a separate screen
 * (`RideChatScreen`).
 */
export function DmScreen() {
  const { conversationId = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const conversation = useConversation(conversationId);
  const messages = useDmMessages(conversationId);
  const send = useSendDm(conversationId);
  const [draft, setDraft] = useState('');
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.data?.length]);

  if (conversation.isError) {
    return (
      <Screen nav={false}>
        <EmptyState>This conversation isn't available. <Link to={BACK}>Back to Messages</Link></EmptyState>
      </Screen>
    );
  }

  const c = conversation.data;
  const readOnly = c ? readOnlyNotice(c) : null;
  const canSend = draft.trim().length > 0 && !send.isPending && !!c && !readOnly;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    try {
      await send.mutateAsync(draft);
      setDraft('');
    } catch {
      toast("Couldn't send. Try again in a moment.");
    }
  };

  const rows = groupMessages(messages.data ?? [], (iso) => dayLabel(iso));

  return (
    <div className={s.page}>
      <header className={s.header}>
        <button type="button" className={s.round} aria-label="Back to Messages" onClick={() => navigate(BACK)}>
          <Icon name="back" size={20} strokeWidth={2} />
        </button>
        <div className={s.head}>
          <h1 className={s.headTitle}>{c?.other.name ?? ''}</h1>
          {c?.other.enrollment && (
            <span className={s.headSub}>
              <VerifiedCheck size={12} />
              {c.other.enrollment}
            </span>
          )}
        </div>
        <span />
      </header>

      {c && <SubjectStrip conversation={c} />}
      {c && (c.subject.kind === 'match' || c.subject.kind === 'ride') && <RequestBanner conversation={c} subject={c.subject} />}

      <div ref={logRef} className={s.log} role="log" aria-label="Messages" aria-live="polite">
        {messages.isSuccess && rows.length === 0 && c?.canReply && (
          <p className={s.start}>{dmIntro(c)}</p>
        )}
        {rows.map((row) =>
          row.kind === 'day' ? (
            <div key={row.key} className={s.day}>{row.label}</div>
          ) : row.kind === 'event' ? null /* DMs have no event lines */ : row.message.mine ? (
            <div key={row.key} className={cx(s.bubble, s.mine, row.tight && s.tight)}>
              <span className="visually-hidden">You: </span>
              {row.message.text}
            </div>
          ) : (
            <div key={row.key} className={cx(s.theirs, row.tight && s.tight)}>
              <div className={s.bubble}>
                <span className="visually-hidden">{c?.other.name ?? 'Them'}: </span>
                {row.message.text}
              </div>
            </div>
          ),
        )}
      </div>

      <footer className={s.composer}>
        {c?.subject.kind === 'listing' && (
          <p className={s.note}>Meet on campus and pay in person. Cirxle never handles payments.</p>
        )}
        {readOnly ? (
          <p className={s.readOnly}>{readOnly}</p>
        ) : (
          <form className={s.field} onSubmit={onSubmit}>
            <label className="visually-hidden" htmlFor="dm-draft">Message</label>
            <input
              id="dm-draft"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={c ? (c.other.anonymous ? 'Message the poster' : `Message ${c.other.name}`) : 'Message'}
              maxLength={DM_MAX_LENGTH}
              autoComplete="off"
            />
            {draft.length >= COUNTER_FROM && <span className={s.counter} aria-live="polite">{DM_MAX_LENGTH - draft.length} left</span>}
            <button type="submit" className={s.send} aria-label="Send" disabled={!canSend}>
              <Icon name="send" size={18} strokeWidth={2.2} />
            </button>
          </form>
        )}
      </footer>
    </div>
  );
}
