import { useState } from 'react';
import { Link } from 'react-router';
import { SPORTS, type Match } from '@circle/shared';
import { Card, FilterBar, FilterMenu, Icon, useToast } from '../../ui';
import { cx } from '../../lib/cx';
import { dmPath, useMatches, useMessageOrganizer, useRequestToJoin } from '../sports/hooks';
import { matchesWhen, WHEN_FILTERS, type WhenFilter } from './filters';
import { ListState } from './ListState';
import { gameChatPath, gamePath, matchAction, matchTime, needLabel } from './matchView';
import s from './Explore.module.css';

type SportFilter = 'all' | Match['sport'];

/**
 * Sports: matches that need players, recruiting first and full ones last (the API's order).
 * Tapping a card opens the game (`/games/:id`). "I'm in" files a join request and opens a private
 * DM with the organizer. Players who are in share the game's group chat.
 */
export function SportsSection() {
  const [now] = useState(() => new Date());
  const [sport, setSport] = useState<SportFilter>('all');
  const [when, setWhen] = useState<WhenFilter>('any');
  const matches = useMatches();
  const requesting = useRequestToJoin();
  const messaging = useMessageOrganizer();
  const toast = useToast();

  const all = matches.data ?? [];
  // Offer only sports that have matches right now, in the canonical order.
  const sportFilters: ReadonlyArray<{ value: SportFilter; label: string }> = [
    { value: 'all', label: 'Any sport' },
    ...SPORTS.filter((sp) => all.some((m) => m.sport === sp)).map((sp) => ({ value: sp, label: sp })),
  ];
  const visible = all.filter(
    (m) => m.status !== 'cancelled' && (sport === 'all' || m.sport === sport) && matchesWhen(m.startsAt, when, now),
  );

  return (
    <>
      <div className={s.filters}>
        <FilterBar>
          <FilterMenu label="Sport" options={sportFilters} value={sport} onChange={setSport} />
          <FilterMenu label="When" options={WHEN_FILTERS} value={when} onChange={setWhen} />
        </FilterBar>
      </div>
      <ListState
        isPending={matches.isPending}
        isError={matches.isError}
        isEmpty={visible.length === 0}
        noun="matches"
        emptyText="No matches here yet. Find players for one?"
      >
        <ul className={s.list} aria-label="Matches">
          {visible.map((m) => (
            <MatchCard
              key={m.id}
              match={m}
              now={now}
              busy={requesting.pendingId === m.id || messaging.pendingId === m.id}
              onRequest={() => void requesting.start(m.id)}
              onMessage={() => void messaging.start(m.id)}
            />
          ))}
        </ul>
      </ListState>
      <button type="button" className={s.simulate} onClick={() => toast('Court booking is coming soon.')}>
        <span className={s.simulateText}>
          <span className={s.simulateTitle}>Reserve a court</span>
          <span className={s.small}>Coming soon</span>
        </span>
        <Icon name="chevronRight" size={18} />
      </button>
    </>
  );
}

interface MatchCardProps {
  match: Match;
  now: Date;
  busy: boolean;
  onRequest: () => void;
  onMessage: () => void;
}

function MatchCard({ match, now, ...actions }: MatchCardProps) {
  const time = matchTime(match.startsAt, now);
  return (
    <Card as="li" className={s.matchCard} aria-label={`${match.sport}, ${time}`}>
      <div className={s.matchBody}>
        <Link to={gamePath(match.id)} className={cx(s.stretched, s.matchTitle)}>{match.sport}</Link>
        {/* The organizer by display name only: never an enrollment number. */}
        <span className={s.meta}>{[match.organizer.name, match.venue, time].filter(Boolean).join(' · ')}</span>
        <span className={s.matchLevel}>
          {match.level && `${match.level} · `}
          <span className={s.need}>{needLabel(match)}</span>
        </span>
      </div>
      <MatchCardAction match={match} {...actions} />
    </Card>
  );
}

function MatchCardAction({ match, busy, onRequest, onMessage }: Omit<MatchCardProps, 'now'>) {
  /** Open my existing DM with the organizer, or create it. */
  const toDm = (label: string, className: string | undefined) =>
    match.conversationId ? (
      <Link to={dmPath(match.conversationId)} className={cx(s.pill, className)}>{label}</Link>
    ) : (
      <button type="button" className={cx(s.pill, className)} disabled={busy} onClick={onMessage}>{label}</button>
    );

  switch (matchAction(match)) {
    case 'yours':
      return (
        <Link to="/plans?tab=messages" className={cx(s.pill, s.pillSoft)} aria-label="Yours · see requests in Messages">
          Yours
        </Link>
      );
    case 'join':
      return (
        <button type="button" className={cx(s.pill, s.pillPrimary)} disabled={busy} onClick={onRequest}>
          {busy ? 'Sending…' : "I'm in"}
        </button>
      );
    case 'requested':
      return toDm('Requested', s.pillSoft);
    case 'accepted':
      return <Link to={gameChatPath(match.id)} className={cx(s.pill, s.pillSoft)} aria-label="You're in · open the group chat">You're in</Link>;
    case 'removed':
      return <span className={cx(s.pill, s.pillMuted)}>Removed</span>;
    case 'ask_again':
      return (
        <button type="button" className={cx(s.pill, s.pillOutline)} disabled={busy} onClick={onRequest}>
          {busy ? 'Sending…' : 'Ask again'}
        </button>
      );
    case 'message':
      return toDm('Message', s.pillOutline);
    case 'played':
      return <span className={cx(s.pill, s.pillMuted)}>Played</span>;
    case 'cancelled':
      return <span className={cx(s.pill, s.pillMuted)}>Cancelled</span>;
  }
}
