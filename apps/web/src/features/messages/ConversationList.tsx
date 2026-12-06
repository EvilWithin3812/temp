import { useState } from 'react';
import { Link } from 'react-router';
import type { Conversation } from '@circle/shared';
import { Avatar, CountBadge, EmptyState, VerifiedCheck } from '../../ui';
import { cx } from '../../lib/cx';
import { timeAgo } from '../../lib/format';
import { needLabel } from '../explore/matchView';
import { isRideFull } from '../explore/rideView';
import { closedTag } from '../lostfound/view';
import { ConfirmSheet } from '../groupChat/ConfirmSheet';
import { useHideConversation } from './hooks';
import { useInbox } from './inbox';
import { previewOf, subjectLine } from './view';
import s from './Messages.module.css';

/**
 * Plans → Messages: people only, one-to-one DMs (Buy & Sell, Sports, Rides, Lost & Found). Requests
 * waiting for my answer come first; group chats live with their ride or game on Plans. Buy & Sell
 * shows the other side's name + enrollment ✓; Sports and Rides show first names only.
 */
export function ConversationList() {
  const { data, isPending, isError } = useInbox();
  if (isPending) return <EmptyState>Loading messages…</EmptyState>;
  if (isError || !data) return <EmptyState>Couldn't load your messages. Try again in a bit.</EmptyState>;
  if (data.requests.length === 0 && data.chats.length === 0) {
    return <EmptyState>No messages yet. Chats with sellers, hosts, organizers and Lost &amp; Found posters show up here.</EmptyState>;
  }

  return (
    <>
      {data.requests.length > 0 && <Section title={`Requests · ${data.requests.length}`} listLabel="Requests" items={data.requests} request />}
      {data.chats.length > 0 && <Section title="Chats" listLabel="Conversations" items={data.chats} />}
    </>
  );
}

function Section({ title, listLabel, items, request = false }: { title: string; listLabel: string; items: Conversation[]; request?: boolean }) {
  const hide = useHideConversation();
  const [confirming, setConfirming] = useState<Conversation | null>(null);
  return (
    <section>
      <h2 className={s.sectionLabel}>{title}</h2>
      <ul className={s.list} aria-label={listLabel}>
        {items.map((c) => (
          <li key={c.id} className={cx(s.row, c.unread > 0 && s.unread)}>
            {request ? (
              // A request waiting for my answer: accept or decline it first (no Delete).
              <DmRow c={c} request />
            ) : (
              // Swipe left for Delete (also reachable with Tab: focusing it scrolls it into view).
              <div className={s.swipe}>
                <DmRow c={c} request={false} />
                <button type="button" className={s.deleteAction} aria-label={`Delete chat with ${c.other.name}`} onClick={() => setConfirming(c)}>
                  Delete
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {confirming && (
        <ConfirmSheet
          title="Delete this chat?"
          text={`It's removed for you only. ${confirming.other.anonymous ? 'The poster' : confirming.other.name} still has it, and it comes back if they write again.`}
          confirmLabel="Delete chat"
          cancelLabel="Keep"
          pending={false}
          onConfirm={() => {
            hide.mutate(confirming.id);
            setConfirming(null);
          }}
          onClose={() => setConfirming(null)}
        />
      )}
    </section>
  );
}

/** "Wants a seat" / "Wants to join" on a request to me. */
const askLabel = (c: Conversation) => (c.subject.kind === 'ride' ? 'Wants a seat' : 'Wants to join');

function DmRow({ c, request }: { c: Conversation; request: boolean }) {
  return (
    <Link to={`/messages/${c.id}`} className={s.link}>
      <Avatar name={c.other.name} anonymous={c.other.anonymous} />
      <span className={s.text}>
        <span className={s.top}>
          <span className={s.name}>{c.other.name}</span>
          {c.other.enrollment && (
            <span className={s.enrollment}>
              <VerifiedCheck size={12} />
              {c.other.enrollment}
            </span>
          )}
          <span className={s.time}>{timeAgo(c.lastMessage?.sentAt ?? c.updatedAt)}</span>
        </span>
        <span className={s.listing}>
          {request && <span className={s.askTag}>{askLabel(c)}</span>}
          <span className={s.listingTitle}>{subjectLine(c.subject)}</span>
          <SubjectTag subject={c.subject} />
        </span>
        <span className={s.preview}>{previewOf(c)}</span>
      </span>
      <CountBadge count={c.unread} />
    </Link>
  );
}

/** SOLD on a sold listing; "Need N" / "Full" on a match; "Full" on a full ride. */
function SubjectTag({ subject }: { subject: Conversation['subject'] }) {
  if (subject.kind === 'listing') return subject.status === 'sold' ? <span className={s.soldTag}>SOLD</span> : null;
  if (subject.kind === 'lost') {
    const tag = closedTag({ kind: subject.itemKind, status: subject.status });
    return tag ? <span className={s.soldTag}>{tag}</span> : null;
  }
  if (subject.kind === 'ride') {
    return subject.status === 'full' || (subject.status === 'open' && isRideFull(subject))
      ? <span className={s.needTag}>Full</span>
      : null;
  }
  if (subject.status !== 'recruiting' && subject.status !== 'full') return null;
  return <span className={s.needTag}>{needLabel(subject)}</span>;
}
