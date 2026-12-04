import { Link, useSearchParams } from 'react-router';
import {
  itemActionLabel,
  itemChatHref,
  itemHref,
  itemMeta,
  itemRole,
  itemRowMeta,
  itemTitle,
  mergePlanItems,
  type PlanItem,
} from '../features/plans/planItems';
import { ConversationList } from '../features/messages/ConversationList';
import { useDmUnread, useGroupUnread } from '../features/messages/inbox';
import { useMyRides } from '../features/rides/hooks';
import { useMyMatches } from '../features/sports/hooks';
import { BigTitle, EmptyState, Icon, Screen, Segmented } from '../ui';
import { cx } from '../lib/cx';
import { countdown, plural } from '../lib/format';
import s from './PlansScreen.module.css';

type Tab = 'plans' | 'messages';

/**
 * Plans | Messages. Plans: my rides and games, each with its group chat. Messages: one-to-one DMs
 * only. Each tab shows its own unread count. The tab lives in the URL (`/plans?tab=messages`).
 */
export function PlansScreen() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'messages' ? 'messages' : 'plans';
  const myRides = useMyRides().data;
  const myMatches = useMyMatches().data;
  const groupUnread = useGroupUnread().total;
  const dmUnread = useDmUnread();

  const planCount = myRides && myMatches ? myRides.length + myMatches.length : 0;
  const subtitle = tab === 'plans'
    ? planCount ? `${plural(planCount, 'plan')} coming up` : undefined
    : dmUnread ? plural(dmUnread, 'unread message') : undefined;

  return (
    <Screen>
      <div style={{ paddingTop: 56 }}>
        <BigTitle subtitle={subtitle}>Plans</BigTitle>
      </div>
      <div className={s.tabs}>
        <Segmented
          label="Plans or messages"
          options={[
            { value: 'plans', label: 'Plans', count: groupUnread },
            { value: 'messages', label: 'Messages', count: dmUnread },
          ]}
          value={tab}
          onChange={(t) => setParams(t === 'messages' ? { tab: 'messages' } : {}, { replace: true })}
        />
      </div>
      {tab === 'plans' ? <PlansTab /> : <ConversationList />}
    </Screen>
  );
}

/** My upcoming rides and matches (hosting / organizing, or accepted into), by start time. */
function PlansTab() {
  const rides = useMyRides();
  const matches = useMyMatches();
  const unread = useGroupUnread();

  if (rides.isPending || matches.isPending) return null;
  if (rides.isError || matches.isError) return <EmptyState>Couldn't load your plans. Try again in a bit.</EmptyState>;

  const [next, ...later] = mergePlanItems(rides.data, matches.data);
  if (!next) return <EmptyState>Nothing planned yet. Ask for a seat on a ride or join a match from Explore.</EmptyState>;
  const unreadOf = (item: PlanItem) => (item.kind === 'ride' ? unread.rides.get(item.ride.id) : unread.games.get(item.match.id)) ?? 0;

  return (
    <>
      <section className={s.next} aria-label="Next up">
        <div className={s.countdown}>{countdown(next.startsAt)} · {next.kind === 'ride' ? 'Ride' : 'Game'}</div>
        <h2 className={s.nextTitle}>{itemTitle(next)}</h2>
        <div className={s.nextMeta}>{itemMeta(next)} · {itemRole(next)}</div>
        <div className={s.nextActions}>
          <Link to={itemHref(next)} className={s.openChat}>{itemActionLabel(next)}</Link>
          <ChatButton href={itemChatHref(next)} unread={unreadOf(next)} onInk />
        </div>
      </section>

      {later.length > 0 && (
        <>
          <h2 className={s.label}>Later</h2>
          <ul className={s.list}>
            {later.map((item) => (
              <li key={item.key} className={s.row}>
                <Link to={itemHref(item)} className={s.rowLink}>
                  <span className={s.kindIcon} aria-hidden="true">
                    <Icon name={item.kind === 'ride' ? 'car' : 'ball'} size={18} />
                  </span>
                  <span className={s.rowText}>
                    <span className={s.rowTitle}>{itemTitle(item)}</span>
                    <span className={s.rowMeta}>{itemRowMeta(item)}</span>
                  </span>
                </Link>
                <ChatButton href={itemChatHref(item)} unread={unreadOf(item)} />
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** Opens the plan's group chat; a cobalt count when it has unread messages. */
function ChatButton({ href, unread, onInk = false }: { href: string | null; unread: number; onInk?: boolean }) {
  if (!href) return null;
  return (
    <Link to={href} className={cx(s.chatButton, onInk && s.chatOnInk)} aria-label={unread ? `Group chat, ${unread} unread` : 'Group chat'}>
      <Icon name="chat" size={20} />
      {unread > 0 && <span className={s.chatCount} aria-hidden="true">{unread}</span>}
    </Link>
  );
}
