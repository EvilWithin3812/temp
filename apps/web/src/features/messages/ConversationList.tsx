import { Link } from 'react-router';
import type { Conversation, MatchChat, RideChat } from '@circle/shared';
import { Avatar, CountBadge, EmptyState, Icon, VerifiedCheck } from '../../ui';
import { cx } from '../../lib/cx';
import { timeAgo } from '../../lib/format';
import { gameChatPath, matchTime, needLabel } from '../explore/matchView';
import { isRideFull, rideChatPath } from '../explore/rideView';
import { closedTag } from '../lostfound/view';
import { chatPreview as gameChatPreview } from '../matchChat/view';
import { chatPreview } from '../rideChat/view';
import { useInbox } from './inbox';
import { previewOf, subjectLine } from './view';
import s from './Messages.module.css';

/**
 * Plans → Messages: my one-to-one DMs (Buy & Sell listings, Sports matches, Rides, Lost & Found)
 * and the group chats of rides and games I'm in, most recent first. Buy & Sell shows the other side's name +
 * enrollment ✓; Sports, Rides and group chats show first names only.
 */
export function ConversationList() {
  const { data, isPending, isError } = useInbox();
  if (isPending) return <EmptyState>Loading messages…</EmptyState>;
  if (isError || !data) return <EmptyState>Couldn't load your messages. Try again in a bit.</EmptyState>;
  if (data.length === 0) {
    return <EmptyState>No messages yet. Ask for a seat in Rides, message a seller in Buy &amp; Sell, or join a match in Sports.</EmptyState>;
  }

  return (
    <ul className={s.list} aria-label="Conversations">
      {data.map((item) => (
        <li key={item.key} className={cx(s.row, item.unread > 0 && s.unread)}>
          {item.kind === 'dm' ? <DmRow c={item.conversation} /> : item.kind === 'group' ? <GroupRow chat={item.chat} /> : <GameGroupRow chat={item.chat} />}
        </li>
      ))}
    </ul>
  );
}

function DmRow({ c }: { c: Conversation }) {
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
          <span className={s.listingTitle}>{subjectLine(c.subject)}</span>
          <SubjectTag subject={c.subject} />
        </span>
        <span className={s.preview}>{previewOf(c)}</span>
      </span>
      <CountBadge count={c.unread} />
    </Link>
  );
}

/** A ride's group chat: destination + "Group", the ride's time and size, and the last line ("Asha: on my way"). */
function GroupRow({ chat }: { chat: RideChat }) {
  const people = chat.members.length;
  return (
    <Link to={rideChatPath(chat.rideId)} className={s.link}>
      <span className={s.groupIcon} aria-hidden="true">
        <Icon name="car" size={20} />
      </span>
      <span className={s.text}>
        <span className={s.top}>
          <span className={s.name}>{chat.ride.destination}</span>
          <span className={s.groupTag}>Group</span>
          <span className={s.time}>{timeAgo(chat.updatedAt)}</span>
        </span>
        <span className={s.listing}>
          <span className={s.listingTitle}>{matchTime(chat.ride.departAt)} · {people} {people === 1 ? 'person' : 'people'}</span>
        </span>
        <span className={s.preview}>{chatPreview(chat)}</span>
      </span>
      <CountBadge count={chat.unread} />
    </Link>
  );
}

/** A game's group chat: sport + "Group", the game's time and size, and the last line ("Dev: bring a bat"). */
function GameGroupRow({ chat }: { chat: MatchChat }) {
  const people = chat.members.length;
  return (
    <Link to={gameChatPath(chat.matchId)} className={s.link}>
      <span className={s.groupIcon} aria-hidden="true">
        <Icon name="ball" size={20} />
      </span>
      <span className={s.text}>
        <span className={s.top}>
          <span className={s.name}>{chat.match.sport}</span>
          <span className={s.groupTag}>Group</span>
          <span className={s.time}>{timeAgo(chat.updatedAt)}</span>
        </span>
        <span className={s.listing}>
          <span className={s.listingTitle}>{matchTime(chat.match.startsAt)} · {people} {people === 1 ? 'person' : 'people'}</span>
        </span>
        <span className={s.preview}>{gameChatPreview(chat)}</span>
      </span>
      <CountBadge count={chat.unread} />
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
