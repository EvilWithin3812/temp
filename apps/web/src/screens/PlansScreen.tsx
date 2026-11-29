import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { usePlans } from '../features/plans/hooks';
import { PlanOptionsSheet } from '../features/plans/PlanOptionsSheet';
import { itemMeta, itemTitle, matchHref, mergePlanItems, type PlanItem } from '../features/plans/planItems';
import { ConversationList } from '../features/messages/ConversationList';
import { useConversations } from '../features/messages/hooks';
import { useMyMatches } from '../features/sports/hooks';
import { BigTitle, CountBadge, EmptyState, Icon, IconButton, Screen, Segmented } from '../ui';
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
  const plans = usePlans().data;
  const myMatches = useMyMatches().data;
  const conversations = useConversations().data;

  const count = <T,>(list: T[], unreadOf: (x: T) => number, noun: string, tail: string) =>
    list.length ? `${plural(list.length, noun)}${tail} · ${plural(list.reduce((n, x) => n + unreadOf(x), 0), 'unread message')}` : undefined;
  const subtitle = tab === 'plans'
    ? plans && myMatches && count(mergePlanItems(plans, myMatches), (i) => (i.kind === 'plan' ? i.plan.unread : 0), 'plan', ' coming up')
    : conversations && count(conversations, (c) => c.unread, 'conversation', '');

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

/** Rides (group chats) and my upcoming matches (organizing, or accepted into), by start time. */
function PlansTab() {
  const plans = usePlans();
  const matches = useMyMatches();
  const [optionsFor, setOptionsFor] = useState<string | null>(null);

  if (plans.isPending || matches.isPending) return null;
  if (plans.isError || matches.isError) return <EmptyState>Couldn't load your plans. Try again in a bit.</EmptyState>;

  const [next, ...later] = mergePlanItems(plans.data, matches.data);
  const selected = plans.data.find((p) => p.id === optionsFor) ?? null;

  return (
    <>
      {!next ? (
        <EmptyState>Nothing planned yet. Join a ride or a match from Explore.</EmptyState>
      ) : (
        <>
          <section className={s.next} aria-label="Next up">
            <div className={s.countdown}>{countdown(next.startsAt)}</div>
            <h2 className={s.nextTitle}>{itemTitle(next)}</h2>
            <div className={s.nextMeta}>
              {itemMeta(next)}
              {next.kind === 'match' && next.match.isMine && <span className={s.yoursOnInk}>Yours</span>}
            </div>
            <div className={s.nextActions}>
              {next.kind === 'plan' ? (
                <>
                  <Link to={`/plans/${next.plan.id}`} className={s.openChat}>
                    Open chat
                    <CountBadge count={next.plan.unread} muted={next.plan.muted} />
                  </Link>
                  <button
                    type="button"
                    className={s.moreOnInk}
                    aria-label={`Options for ${next.plan.title}`}
                    onClick={() => setOptionsFor(next.plan.id)}
                  >
                    <Icon name="more" size={20} strokeWidth={2.4} />
                  </button>
                </>
              ) : (
                <Link to={matchHref(next.match)} className={s.openChat}>
                  {next.match.isMine ? 'See requests' : `Message ${next.match.organizer.name}`}
                </Link>
              )}
            </div>
          </section>

          {later.length > 0 && (
            <>
              <h2 className={s.label}>Later</h2>
              <ul className={s.list}>
                {later.map((item) => (
                  <PlanRow key={item.key} item={item} onOptions={setOptionsFor} />
                ))}
              </ul>
            </>
          )}
        </>
      )}

      <PlanOptionsSheet plan={selected} onClose={() => setOptionsFor(null)} />
    </>
  );
}

function PlanRow({ item, onOptions }: { item: PlanItem; onOptions: (planId: string) => void }) {
  const title = itemTitle(item);
  if (item.kind === 'match') {
    return (
      <li className={s.row}>
        <Link to={matchHref(item.match)} className={s.rowLink}>
          <span className={s.rowTitle}>
            {title}
            {item.match.isMine && <span className={s.yours}>Yours</span>}
          </span>
          <span className={s.rowMeta}>{itemMeta(item)}</span>
        </Link>
      </li>
    );
  }
  const p = item.plan;
  return (
    <li className={s.row}>
      <Link to={`/plans/${p.id}`} className={s.rowLink}>
        <span className={s.rowTitle}>
          {title}
          {p.isOrganizer && <span className={s.yours}>Yours</span>}
        </span>
        <span className={s.rowMeta}>{itemMeta(item)}</span>
      </Link>
      <CountBadge count={p.unread} muted={p.muted} />
      <IconButton icon="more" label={`Options for ${title}`} iconSize={20} onClick={() => onOptions(p.id)} />
    </li>
  );
}
