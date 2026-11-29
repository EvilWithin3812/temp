import { useState } from 'react';
import { Link } from 'react-router';
import type { Plan } from '@circle/shared';
import { usePlans } from '../features/plans/hooks';
import { PlanOptionsSheet } from '../features/plans/PlanOptionsSheet';
import { BigTitle, EmptyState, Icon, IconButton, Screen } from '../ui';
import { clock, countdown, dayLabel, plural } from '../lib/format';
import { cx } from '../lib/cx';
import s from './PlansScreen.module.css';

const meta = (p: Plan) => `${dayLabel(p.startsAt)} · ${clock(p.startsAt)} · ${p.subtitle}`;

export function PlansScreen() {
  const { data: plans, isPending, isError } = usePlans();
  const [optionsFor, setOptionsFor] = useState<string | null>(null);

  if (isPending) return <Screen><BigTitle>Plans</BigTitle></Screen>;
  if (isError) return <Screen><BigTitle>Plans</BigTitle><EmptyState>Couldn't load your plans. Try again in a bit.</EmptyState></Screen>;

  const [next, ...later] = plans;
  const unread = plans.reduce((n, p) => n + p.unread, 0);
  const selected = plans.find((p) => p.id === optionsFor) ?? null;

  return (
    <Screen>
      <div style={{ paddingTop: 56 }}>
        <BigTitle subtitle={plans.length ? `${plural(plans.length, 'plan')} coming up · ${plural(unread, 'unread message')}` : undefined}>Plans</BigTitle>
      </div>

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
                {next.unread > 0 && <span className={cx(s.badge, next.muted && s.badgeMuted)} aria-label={`${next.unread} unread`}>{next.unread}</span>}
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
                    {p.unread > 0 && <span className={cx(s.badge, p.muted && s.badgeMuted)} aria-label={`${p.unread} unread`}>{p.unread}</span>}
                    <IconButton icon="more" label={`Options for ${p.title}`} iconSize={20} onClick={() => setOptionsFor(p.id)} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      <PlanOptionsSheet plan={selected} onClose={() => setOptionsFor(null)} />
    </Screen>
  );
}
