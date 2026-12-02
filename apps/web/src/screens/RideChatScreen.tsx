import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { DM_MAX_LENGTH, type RideChat } from '@circle/shared';
import { canLeaveRide, rideHeading } from '../features/explore/rideView';
import { groupMessages } from '../features/plans/groupMessages';
import { useRideChat, useRideChatMessages, useSendRideChat } from '../features/rideChat/hooks';
import { chatReadOnlyNotice, chatSubtitle, emptyChatText, eventText } from '../features/rideChat/view';
import { RemoveRiderSheet, type RemoveRiderTarget } from '../features/rides/RemoveRiderSheet';
import { Avatar, Button, EmptyState, Icon, Screen, Sheet, useToast } from '../ui';
import { dayLabel } from '../lib/format';
import { cx } from '../lib/cx';
import dm from './DmScreen.module.css';
import s from './RideChatScreen.module.css';

const MESSAGES = '/plans?tab=messages';
/** Show how much room is left only when it's getting close. */
const COUNTER_FROM = DM_MAX_LENGTH - 100;

/**
 * `/rides/:rideId/chat`: a ride's group chat, for the host and accepted riders only (anyone else
 * gets "not available", like a missing chat). First names only. Others' messages show the sender's
 * name; events (joined, left, was removed, is now the host) are muted lines. Read-only once the
 * ride has left (`canSend`). The host can remove a rider from the members sheet. Polls while open.
 */
export function RideChatScreen() {
  const { rideId = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const chat = useRideChat(rideId);
  const messages = useRideChatMessages(rideId);
  const send = useSendRideChat(rideId);
  const [draft, setDraft] = useState('');
  const [membersOpen, setMembersOpen] = useState(false);
  const [removing, setRemoving] = useState<RemoveRiderTarget | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  // Opened from a link (e.g. a reload) there's nothing to go back to: Messages it is.
  const back = () => (location.key === 'default' ? navigate(MESSAGES) : navigate(-1));

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.data?.length]);

  if (chat.isError || messages.isError) {
    return (
      <Screen nav={false}>
        <EmptyState>This group chat isn't available. <Link to={MESSAGES}>Back to Messages</Link></EmptyState>
      </Screen>
    );
  }

  const c = chat.data;
  const readOnly = c ? chatReadOnlyNotice(c) : null;
  const canSend = draft.trim().length > 0 && !send.isPending && !!c && !readOnly;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    try {
      await send.mutateAsync(draft);
      setDraft('');
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message : "Couldn't send. Try again in a moment.");
    }
  };

  const rows = groupMessages(messages.data ?? [], (iso) => dayLabel(iso));

  return (
    <div className={dm.page}>
      <header className={dm.header}>
        <button type="button" className={dm.round} aria-label="Back" onClick={back}>
          <Icon name="back" size={20} strokeWidth={2} />
        </button>
        <div className={dm.head}>
          <h1 className={dm.headTitle}>{c ? rideHeading(c.ride) : ''}</h1>
          {c && <span className={s.headSub}>{chatSubtitle(c)}</span>}
        </div>
        <button type="button" className={dm.round} aria-label="Members" disabled={!c} onClick={() => setMembersOpen(true)}>
          <Icon name="user" size={20} strokeWidth={2} />
        </button>
      </header>

      <div ref={logRef} className={dm.log} role="log" aria-label="Messages" aria-live="polite">
        {c && messages.isSuccess && rows.length === 0 && <p className={dm.start}>{emptyChatText(c)}</p>}
        {rows.map((row) => {
          if (row.kind === 'day') return <div key={row.key} className={dm.day}>{row.label}</div>;
          const m = row.message;
          if (row.kind === 'event') return <p key={row.key} className={s.event}>{eventText(m)}</p>;
          if (m.mine) {
            return (
              <div key={row.key} className={cx(dm.bubble, dm.mine, row.tight && dm.tight)}>
                <span className="visually-hidden">You: </span>
                {m.text}
              </div>
            );
          }
          return (
            <div key={row.key} className={cx(dm.theirs, row.tight && dm.tight)}>
              {row.showName && <span className={s.from} aria-hidden="true">{m.from}</span>}
              <div className={dm.bubble}>
                <span className="visually-hidden">{m.from}: </span>
                {m.text}
              </div>
            </div>
          );
        })}
      </div>

      <footer className={dm.composer}>
        {readOnly ? (
          <p className={dm.readOnly}>{readOnly}</p>
        ) : (
          <form className={dm.field} onSubmit={onSubmit}>
            <label className="visually-hidden" htmlFor="ride-chat-draft">Message</label>
            <input
              id="ride-chat-draft"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Message the ride"
              maxLength={DM_MAX_LENGTH}
              autoComplete="off"
            />
            {draft.length >= COUNTER_FROM && <span className={dm.counter} aria-live="polite">{DM_MAX_LENGTH - draft.length} left</span>}
            <button type="submit" className={dm.send} aria-label="Send" disabled={!canSend}>
              <Icon name="send" size={18} strokeWidth={2.2} />
            </button>
          </form>
        )}
      </footer>

      {c && (
        <MembersSheet
          chat={c}
          open={membersOpen}
          onClose={() => setMembersOpen(false)}
          onRemove={(target) => {
            setMembersOpen(false);
            setRemoving(target);
          }}
          onOpenRide={() => navigate(`/rides/${encodeURIComponent(c.rideId)}`)}
        />
      )}
      <RemoveRiderSheet target={removing} onClose={() => setRemoving(null)} />
    </div>
  );
}

interface MembersSheetProps {
  chat: RideChat;
  open: boolean;
  onClose: () => void;
  onRemove: (target: RemoveRiderTarget) => void;
  onOpenRide: () => void;
}

/** Who's in the ride: host first, then riders by first name. The host can remove a rider before it leaves. */
function MembersSheet({ chat, open, onClose, onRemove, onOpenRide }: MembersSheetProps) {
  const canRemove = chat.amHost && canLeaveRide({ status: chat.ride.status, departAt: chat.ride.departAt, inRide: true });
  return (
    <Sheet open={open} title="In this ride" showTitle onClose={onClose}>
      <ul className={s.members} aria-label="Members">
        {chat.members.map((m, i) => {
          const meta = [m.isOrganizer && 'Host', m.isMe && 'You'].filter(Boolean).join(' · ');
          return (
            <li key={`${i}:${m.name}`} className={s.member}>
              <Avatar name={m.name} />
              <span className={s.memberText}>
                <span className={s.memberName}>{m.name}</span>
                {meta && <span className={s.memberMeta}>{meta}</span>}
              </span>
              {canRemove && m.requestId && (
                <Button size="sm" variant="secondary" aria-label={`Remove ${m.name}`} onClick={() => onRemove({ requestId: m.requestId!, name: m.name })}>
                  Remove
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <Button block variant="secondary" onClick={onOpenRide}>Ride details</Button>
    </Sheet>
  );
}
