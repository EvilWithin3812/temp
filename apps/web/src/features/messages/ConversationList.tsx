import { Link } from 'react-router';
import { CountBadge, EmptyState, VerifiedCheck } from '../../ui';
import { cx } from '../../lib/cx';
import { rupees, timeAgo } from '../../lib/format';
import { useConversations } from './hooks';
import { previewOf } from './view';
import s from './Messages.module.css';

/** Plans → Messages: my one-to-one Buy & Sell DMs, most recent first. */
export function ConversationList() {
  const { data, isPending, isError } = useConversations();
  if (isPending) return <EmptyState>Loading messages…</EmptyState>;
  if (isError) return <EmptyState>Couldn't load your messages. Try again in a bit.</EmptyState>;
  if (data.length === 0) return <EmptyState>No messages yet. Message a seller from Buy &amp; Sell.</EmptyState>;

  return (
    <ul className={s.list} aria-label="Conversations">
      {data.map((c) => (
        <li key={c.id} className={cx(s.row, c.unread > 0 && s.unread)}>
          <Link to={`/messages/${c.id}`} className={s.link}>
            <span className={s.text}>
              <span className={s.top}>
                <span className={s.name}>{c.other.name}</span>
                <span className={s.enrollment}>
                  <VerifiedCheck size={12} />
                  {c.other.enrollment}
                </span>
                <span className={s.time}>{timeAgo(c.lastMessage?.sentAt ?? c.updatedAt)}</span>
              </span>
              <span className={s.listing}>
                <span className={s.listingTitle}>{c.listing.title} · {rupees(c.listing.pricePaise)}</span>
                {c.listing.status === 'sold' && <span className={s.soldTag}>SOLD</span>}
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
