import { Link, useSearchParams } from 'react-router';
import { itemActionLabel, itemHref, itemIsMine, itemMeta, itemTitle, mergePlanItems, type PlanItem } from '../features/plans/planItems';
import { ConversationList } from '../features/messages/ConversationList';
import { useInbox } from '../features/messages/inbox';
import { useMyRides } from '../features/rides/hooks';
import { useMyMatches } from '../features/sports/hooks';
import { BigTitle, EmptyState, Screen, Segmented } from '../ui';
import { countdown, plural } from '../lib/format';
import s from './PlansScreen.module.css';

type Tab = 'plans' | 'messages';
const TABS: ReadonlyArray<{ value: Tab; label: string }> = [
  { value: 'plans', label: 'Plans' },
  { value: 'messages', label: 'Messages' },
];

/** Plans | Messages. The tab lives in the URL (`/plans?tab=messages`) so reloads and links keep it. */
export function PlansScreen() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'messages' ? 'messages' : 'plans';
  const myRides = useMyRides().data;
  const myMatches = useMyMatches().data;
  const conversations = useInbox().data;

  const planCount = myRides && myMatches ? myRides.length + myMatches.length : 0;
  const unread = conversations?.reduce((n, c) => n + c.unread, 0) ?? 0;
  const subtitle = tab === 'plans'
    ? planCount ? `${plural(planCount, 'plan')} coming up` : undefined
    : conversations?.length ? `${plural(conversations.length, 'conversation')} · ${plural(unread, 'unread message')}` : undefined;

  return (
    <Screen>
      <div style={{ paddingTop: 56 }}>
        <BigTitle subtitle={subtitle}>Plans</BigTitle>
      </div>
      <div className={s.tabs}>
        <Segmented
          label="Plans or messages"
          options={TABS}
          value={tab}
          onChange={(t) => setParams(t === 'messages' ? { tab: 'messages' } : {}, { replace: true })}
        />
      </div>
      {tab === 'plans' ? <PlansTab /> : <ConversationList />}
    </Screen>
  );
}

/**
 * My upcoming rides and matches (hosting / organizing, or accepted into), by start time. A ride
 * opens its group chat; a match opens the DM with the organizer, or my requests in Messages when it's mine.
 */
function PlansTab() {
  const rides = useMyRides();
  const matches = useMyMatches();

  if (rides.isPending || matches.isPending) return null;
  if (rides.isError || matches.isError) return <EmptyState>Couldn't load your plans. Try again in a bit.</EmptyState>;

  const [next, ...later] = mergePlanItems(rides.data, matches.data);
  if (!next) return <EmptyState>Nothing planned yet. Ask for a seat on a ride or join a match from Explore.</EmptyState>;

  return (
    <>
      <section className={s.next} aria-label="Next up">
        <div className={s.countdown}>{countdown(next.startsAt)}</div>
        <h2 className={s.nextTitle}>{itemTitle(next)}</h2>
        <div className={s.nextMeta}>
          {itemMeta(next)}
          {itemIsMine(next) && <span className={s.yoursOnInk}>Yours</span>}
        </div>
        <div className={s.nextActions}>
          <Link to={itemHref(next)} className={s.openChat}>{itemActionLabel(next)}</Link>
        </div>
      </section>

      {later.length > 0 && (
        <>
          <h2 className={s.label}>Later</h2>
          <ul className={s.list}>
            {later.map((item) => (
              <PlanRow key={item.key} item={item} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function PlanRow({ item }: { item: PlanItem }) {
  return (
    <li className={s.row}>
      <Link to={itemHref(item)} className={s.rowLink}>
        <span className={s.rowTitle}>
          {itemTitle(item)}
          {itemIsMine(item) && <span className={s.yours}>Yours</span>}
        </span>
        <span className={s.rowMeta}>{itemMeta(item)}</span>
      </Link>
    </li>
  );
}
