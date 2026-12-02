import { Link } from 'react-router';
import type { Conversation } from '@circle/shared';
import { Avatar, CountBadge, EmptyState, VerifiedCheck } from '../../ui';
import { cx } from '../../lib/cx';
import { timeAgo } from '../../lib/format';
import { needLabel } from '../explore/matchView';
import { isRideFull } from '../explore/rideView';
import { closedTag } from '../lostfound/view';
import { useConversations } from './hooks';
import { previewOf, subjectLine } from './view';
import s from './Messages.module.css';

/**
 * Plans → Messages: my one-to-one DMs (Buy & Sell listings, Sports matches and Rides), most recent
 * first. Buy & Sell shows the other side's name + enrollment ✓; Sports and Rides show the first name only.
 */
export function ConversationList() {
  const { data, isPending, isError } = useConversations();
  if (isPending) return <EmptyState>Loading messages…</EmptyState>;
  if (isError) return <EmptyState>Couldn't load your messages. Try again in a bit.</EmptyState>;
  if (data.length === 0) {
    return <EmptyState>No messages yet. Ask for a seat in Rides, message a seller in Buy &amp; Sell, or join a match in Sports.</EmptyState>;
  }

  return (
    <ul className={s.list} aria-label="Conversations">
      {data.map((c) => (
        <li key={c.id} className={cx(s.row, c.unread > 0 && s.unread)}>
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
                <span className={s.listingTitle}>{subjectLine(c.subject)}</span>
                <SubjectTag subject={c.subject} />
              </span>
              <span className={s.preview}>{previewOf(c)}</span>
            </span>
            <CountBadge count={c.unread} />
          </Link>
        </li>
      ))}
    </ul>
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
