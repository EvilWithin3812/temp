import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { DM_MAX_LENGTH } from '@circle/shared';
import { useConversation, useDmMessages, useSendDm } from '../features/messages/hooks';
import { roleLabel } from '../features/messages/view';
import { groupMessages } from '../features/plans/groupMessages';
import { EmptyState, Icon, Screen, useToast, VerifiedCheck } from '../ui';
import { dayLabel, rupees } from '../lib/format';
import { cx } from '../lib/cx';
import chat from './ChatScreen.module.css';
import s from './DmScreen.module.css';

const BACK = '/plans?tab=messages';
/** Show how much room is left only when it's getting close. */
const COUNTER_FROM = DM_MAX_LENGTH - 100;

/**
 * Buy & Sell DM: one-to-one between a buyer and the seller, about one listing. Both sides see each
 * other's display name and enrollment number (never the email). Polls while open.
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
  const canSend = draft.trim().length > 0 && !send.isPending && !!c;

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
    <div className={chat.page}>
      <header className={chat.header}>
        <button type="button" className={chat.round} aria-label="Back to Messages" onClick={() => navigate(BACK)}>
          <Icon name="back" size={20} strokeWidth={2} />
        </button>
        <div className={chat.head}>
          <h1 className={chat.headTitle} style={{ margin: 0 }}>{c?.other.name ?? ''}</h1>
          {c && (
            <span className={s.headSub}>
              <VerifiedCheck size={12} />
              {c.other.enrollment}
            </span>
          )}
        </div>
        <span />
      </header>

      {c && (
        <section className={s.strip} aria-label="Listing">
          <span className={s.stripPhoto} aria-hidden="true" />
          <span className={s.stripText}>
            <span className={s.stripTitle}>{c.listing.title}</span>
            <span className={s.stripMeta}>
              <span className={s.price}>{rupees(c.listing.pricePaise)}</span>
              {c.listing.status === 'sold' && <span className={s.soldTag}>SOLD</span>}
            </span>
          </span>
          <span className={s.role}>{roleLabel(c.role)}</span>
        </section>
      )}

      <div ref={logRef} className={chat.log} role="log" aria-label="Messages" aria-live="polite">
        {messages.isSuccess && rows.length === 0 && c && (
          <p className={s.start}>
            {c.role === 'buyer'
              ? `Say hi to ${c.other.name} and ask about the ${c.listing.title.toLowerCase()}.`
              : `${c.other.name} hasn't written yet.`}
          </p>
        )}
        {rows.map((row) =>
          row.kind === 'day' ? (
            <div key={row.key} className={chat.day}>{row.label}</div>
          ) : row.message.mine ? (
            <div key={row.key} className={cx(chat.bubble, chat.mine, row.tight && chat.tight)}>
              <span className="visually-hidden">You: </span>
              {row.message.text}
            </div>
          ) : (
            <div key={row.key} className={cx(chat.theirs, row.tight && chat.tight)}>
              <div className={chat.bubble}>
                <span className="visually-hidden">{c?.other.name ?? 'Them'}: </span>
                {row.message.text}
              </div>
            </div>
          ),
        )}
      </div>

      <footer className={chat.composer}>
        <p className={s.note}>Meet on campus and pay in person. Circle never handles payments.</p>
        <form className={chat.field} onSubmit={onSubmit}>
          <label className="visually-hidden" htmlFor="dm-draft">Message</label>
          <input
            id="dm-draft"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={c ? `Message ${c.other.name}` : 'Message'}
            maxLength={DM_MAX_LENGTH}
            autoComplete="off"
          />
          {draft.length >= COUNTER_FROM && <span className={s.counter} aria-live="polite">{DM_MAX_LENGTH - draft.length} left</span>}
          <button type="submit" className={chat.send} aria-label="Send" disabled={!canSend}>
            <Icon name="send" size={18} strokeWidth={2.2} />
          </button>
        </form>
      </footer>
    </div>
  );
}
