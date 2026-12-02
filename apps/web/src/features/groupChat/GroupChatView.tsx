import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { DM_MAX_LENGTH } from '@circle/shared';
import { Avatar, Button, EmptyState, Icon, Screen, Sheet, useToast } from '../../ui';
import { dayLabel } from '../../lib/format';
import { cx } from '../../lib/cx';
import { groupMessages } from '../plans/groupMessages';
import { groupEventText, memberMeta, type GroupChatLine, type GroupLeader, type GroupMember } from './view';
import dm from '../../screens/DmScreen.module.css';
import s from './GroupChat.module.css';

const MESSAGES = '/plans?tab=messages';
/** Show how much room is left only when it's getting close. */
const COUNTER_FROM = DM_MAX_LENGTH - 100;

/** A member the leader picked to remove (their join / seat request). */
export interface RemoveTarget {
  requestId: string;
  name: string;
}

/** What a loaded group chat shows; the ride and game screens fill it from their own chat. */
export interface GroupChatInfo {
  title: string;
  subtitle: string;
  members: GroupMember[];
  /** Why the composer is off, or null (I can write). */
  readOnly: string | null;
  /** The hint while there are no lines yet. */
  emptyText: string;
  /** The leader may remove members right now (before departure / the start). */
  canRemove: boolean;
}

interface GroupChatViewProps {
  /** Null while loading. */
  chat: GroupChatInfo | null;
  lines: GroupChatLine[] | undefined;
  linesLoaded: boolean;
  /** Not a member (any more), or the chat is gone. */
  failed: boolean;
  /** "host" (rides) or "organizer" (games): how events and the members sheet name the leader. */
  leader: GroupLeader;
  /** Composer placeholder: "Message the ride", "Message the game". */
  placeholder: string;
  /** The members sheet title: "In this ride", "In this game". */
  membersTitle: string;
  /** The members sheet's link to the subject: "Ride details", "Game details". */
  detailsLabel: string;
  onOpenDetails: () => void;
  send: (text: string) => Promise<unknown>;
  sending: boolean;
  onRemove: (target: RemoveTarget) => void;
  /** The remove confirm sheet (the subject's own). */
  children?: ReactNode;
}

/**
 * A group chat screen (ride: `RideChatScreen`, game: `MatchChatScreen`), for the leader and the
 * accepted members only (anyone else gets "not available", like a missing chat). First names only.
 * Others' messages show the sender's name; events (joined, left, was removed, is now the leader) are
 * muted lines. Read-only once over (`readOnly`). The leader removes members from the members sheet.
 */
export function GroupChatView(props: GroupChatViewProps) {
  const { chat: c, lines, linesLoaded, failed, leader, placeholder, send, sending } = props;
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const [draft, setDraft] = useState('');
  const [membersOpen, setMembersOpen] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  // Opened from a link (e.g. a reload) there's nothing to go back to: Messages it is.
  const back = () => (location.key === 'default' ? navigate(MESSAGES) : navigate(-1));

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines?.length]);

  if (failed) {
    return (
      <Screen nav={false}>
        <EmptyState>This group chat isn't available. <Link to={MESSAGES}>Back to Messages</Link></EmptyState>
      </Screen>
    );
  }

  const readOnly = c?.readOnly ?? null;
  const canSend = draft.trim().length > 0 && !sending && !!c && !readOnly;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    try {
      await send(draft);
      setDraft('');
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message : "Couldn't send. Try again in a moment.");
    }
  };

  const rows = groupMessages(lines ?? [], (iso) => dayLabel(iso));

  return (
    <div className={dm.page}>
      <header className={dm.header}>
        <button type="button" className={dm.round} aria-label="Back" onClick={back}>
          <Icon name="back" size={20} strokeWidth={2} />
        </button>
        <div className={dm.head}>
          <h1 className={dm.headTitle}>{c?.title ?? ''}</h1>
          {c && <span className={s.headSub}>{c.subtitle}</span>}
        </div>
        <button type="button" className={dm.round} aria-label="Members" disabled={!c} onClick={() => setMembersOpen(true)}>
          <Icon name="user" size={20} strokeWidth={2} />
        </button>
      </header>

      <div ref={logRef} className={dm.log} role="log" aria-label="Messages" aria-live="polite">
        {c && linesLoaded && rows.length === 0 && <p className={dm.start}>{c.emptyText}</p>}
        {rows.map((row) => {
          if (row.kind === 'day') return <div key={row.key} className={dm.day}>{row.label}</div>;
          const m = row.message;
          if (row.kind === 'event') return <p key={row.key} className={s.event}>{groupEventText(m, leader)}</p>;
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
            <label className="visually-hidden" htmlFor="group-chat-draft">Message</label>
            <input
              id="group-chat-draft"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={placeholder}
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
        <Sheet open={membersOpen} title={props.membersTitle} showTitle onClose={() => setMembersOpen(false)}>
          <ul className={s.members} aria-label="Members">
            {c.members.map((m, i) => {
              const meta = memberMeta(m, leader);
              return (
                <li key={`${i}:${m.name}`} className={s.member}>
                  <Avatar name={m.name} />
                  <span className={s.memberText}>
                    <span className={s.memberName}>{m.name}</span>
                    {meta && <span className={s.memberMeta}>{meta}</span>}
                  </span>
                  {c.canRemove && m.requestId && (
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`Remove ${m.name}`}
                      onClick={() => {
                        setMembersOpen(false);
                        props.onRemove({ requestId: m.requestId!, name: m.name });
                      }}
                    >
                      Remove
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          <Button block variant="secondary" onClick={props.onOpenDetails}>{props.detailsLabel}</Button>
        </Sheet>
      )}
      {props.children}
    </div>
  );
}
