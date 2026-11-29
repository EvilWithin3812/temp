import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { Plan } from '@circle/shared';
import { usePlans } from '../features/plans/hooks';
import { PlanOptionsSheet } from '../features/plans/PlanOptionsSheet';
import { ConversationList } from '../features/messages/ConversationList';
import { useConversations } from '../features/messages/hooks';
import { BigTitle, CountBadge, EmptyState, Icon, IconButton, Screen, Segmented } from '../ui';
import { clock, countdown, dayLabel, plural } from '../lib/format';
import s from './PlansScreen.module.css';

const meta = (p: Plan) => `${dayLabel(p.startsAt)} · ${clock(p.startsAt)} · ${p.subtitle}`;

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
  const conversations = useConversations().data;

  const count = <T,>(list: T[], unreadOf: (x: T) => number, noun: string, tail: string) =>
    list.length ? `${plural(list.length, noun)}${tail} · ${plural(list.reduce((n, x) => n + unreadOf(x), 0), 'unread message')}` : undefined;
  const subtitle = tab === 'plans'
    ? plans && count(plans, (p) => p.unread, 'plan', ' coming up')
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

function PlansTab() {
  const { data: plans, isPending, isError } = usePlans();
  const [optionsFor, setOptionsFor] = useState<string | null>(null);

  if (isPending) return null;
  if (isError) return <EmptyState>Couldn't load your plans. Try again in a bit.</EmptyState>;

  const [next, ...later] = plans;
  const selected = plans.find((p) => p.id === optionsFor) ?? null;

  return (
    <>
      {!next ? (
        <EmptyState>Nothing planned yet. Join a ride or a match from Explore.</EmptyState>
      ) : (
        <>
          <section className={s.next} aria-label="Next up">
            <div className={s.countdown}>{countdown(next.startsAt)}</div>
            <h2 className={s.nextTitle}>{next.title}</h2>
            <div className={s.nextMeta}>{meta(next)}</div>
            <div className={s.nextActions}>
              <Link to={`/plans/${next.id}`} className={s.openChat}>
                Open chat
                <CountBadge count={next.unread} muted={next.muted} />
              </Link>
              <button type="button" className={s.moreOnInk} aria-label={`Options for ${next.title}`} onClick={() => setOptionsFor(next.id)}>
                <Icon name="more" size={20} strokeWidth={2.4} />
              </button>
            </div>
          </section>

          {later.length > 0 && (
            <>
              <h2 className={s.label}>Later</h2>
              <ul className={s.list}>
                {later.map((p) => (
                  <li key={p.id} className={s.row}>
                    <Link to={`/plans/${p.id}`} className={s.rowLink}>
                      <span className={s.rowTitle}>
                        {p.title}
                        {p.isOrganizer && <span className={s.yours}>Yours</span>}
                      </span>
                      <span className={s.rowMeta}>{meta(p)}</span>
                    </Link>
                    <CountBadge count={p.unread} muted={p.muted} />
                    <IconButton icon="more" label={`Options for ${p.title}`} iconSize={20} onClick={() => setOptionsFor(p.id)} />
                  </li>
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
