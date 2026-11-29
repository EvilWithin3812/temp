import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMessages, usePlan, useSendMessage, useSetMuted } from '../features/plans/hooks';
import { groupMessages } from '../features/plans/groupMessages';
import { EmptyState, Icon, Screen, useToast } from '../ui';
import { clock, dayLabel } from '../lib/format';
import { cx } from '../lib/cx';
import s from './ChatScreen.module.css';

/** Plan group chat. Members appear by first name only. Chat is simulated until the backend exists. */
export function ChatScreen() {
  const { planId = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const plan = usePlan(planId);
  const messages = useMessages(planId);
  const send = useSendMessage(planId);
  const setMuted = useSetMuted();
  const [draft, setDraft] = useState('');
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.data?.length]);

  if (plan.isError) {
    return <Screen nav={false}><EmptyState>This plan is gone. <Link to="/plans">Back to Plans</Link></EmptyState></Screen>;
  }

  const p = plan.data;
  const canSend = draft.trim().length > 0 && !send.isPending && p?.chat === 'active';

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    await send.mutateAsync(draft);
    setDraft('');
  };

  const toggleMute = async () => {
    if (!p) return;
    const next = !p.muted;
    await setMuted.mutateAsync({ planId: p.id, muted: next });
    await plan.refetch();
    toast(next ? 'Muted. Changes and cancellations still reach you.' : 'Notifications on');
  };

  const title = p ? `${p.title} · ${dayLabel(p.startsAt)} ${clock(p.startsAt)}` : '';
  const headInner = (
    <>
      <span className={s.headTitle}>{title}</span>
      <span className={s.headSub}>{p?.subtitle}{p ? ' · group chat simulated' : ''}</span>
    </>
  );

  return (
    <div className={s.page}>
      <header className={s.header}>
        <button type="button" className={s.round} aria-label="Back to Plans" onClick={() => navigate('/plans')}>
          <Icon name="back" size={20} strokeWidth={2} />
        </button>
        {p?.kind === 'ride' ? (
          <Link to={`/rides/${p.refId}`} className={s.head}>{headInner}</Link>
        ) : (
          <div className={s.head}>{headInner}</div>
        )}
        <button
          type="button"
          className={s.round}
          aria-pressed={p?.muted ?? false}
          aria-label={p?.muted ? 'Unmute' : 'Mute'}
          onClick={toggleMute}
          disabled={!p}
        >
          <Icon name="bell" size={20} />
        </button>
      </header>

      <div ref={logRef} className={s.log} role="log" aria-label="Messages" aria-live="polite">
        {groupMessages(messages.data ?? [], (iso) => dayLabel(iso)).map((row) =>
          row.kind === 'day' ? (
            <div key={row.key} className={s.day}>{row.label}</div>
          ) : row.message.mine ? (
            <div key={row.key} className={cx(s.bubble, s.mine, row.tight && s.tight)}>
              <span className="visually-hidden">You: </span>
              {row.message.text}
            </div>
          ) : (
            <div key={row.key} className={cx(s.theirs, row.tight && s.tight)}>
              {row.showName && <span className={s.name}>{row.message.from}</span>}
              <div className={s.bubble}>
                {!row.showName && <span className="visually-hidden">{row.message.from}: </span>}
                {row.message.text}
              </div>
            </div>
          ),
        )}
      </div>

      <footer className={s.composer}>
        {p?.chat === 'archived' ? (
          <div className={s.archived}>This plan has ended. The chat is read-only.</div>
        ) : (
          <form className={s.field} onSubmit={onSubmit}>
            <label className="visually-hidden" htmlFor="chat-draft">Message</label>
            <input id="chat-draft" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Message" maxLength={1000} autoComplete="off" />
            <button type="submit" className={s.send} aria-label="Send" disabled={!canSend}>
              <Icon name="send" size={18} strokeWidth={2.2} />
            </button>
          </form>
        )}
      </footer>
    </div>
  );
}
