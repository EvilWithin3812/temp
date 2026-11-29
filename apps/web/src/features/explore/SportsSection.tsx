import { useState } from 'react';
import { Link } from 'react-router';
import { SPORTS, type Match } from '@circle/shared';
import { Card, FilterBar, FilterMenu, Icon, useToast } from '../../ui';
import { cx } from '../../lib/cx';
import { planChatPath, useJoinMatchAndOpenChat, usePlanFor } from './chat';
import { matchesWhen, WHEN_FILTERS, type WhenFilter } from './filters';
import { useMatches } from './hooks';
import { ListState } from './ListState';
import { matchAction, matchTime, needLabel } from './matchView';
import s from './Explore.module.css';

type SportFilter = 'all' | Match['sport'];

/** Sports: matches that need players. "I'm in" joins and opens the match chat. */
export function SportsSection() {
  const [now] = useState(() => new Date());
  const [sport, setSport] = useState<SportFilter>('all');
  const [when, setWhen] = useState<WhenFilter>('any');
  const matches = useMatches();
  const joining = useJoinMatchAndOpenChat();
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
            <MatchCard key={m.id} match={m} now={now} joining={joining.pendingId === m.id} onJoin={() => joining.join(m.id)} />
          ))}
        </ul>
      </ListState>
      <button type="button" className={s.simulate} onClick={() => toast('Simulated: a court is held for you. Nothing is actually booked.')}>
        <span className={s.simulateText}>
          <span className={s.simulateTitle}>Reserve a court</span>
          <span className={s.small}>Simulation · nothing is actually booked</span>
        </span>
        <Icon name="chevronRight" size={18} />
      </button>
    </>
  );
}

interface MatchCardProps {
  match: Match;
  now: Date;
  joining: boolean;
  onJoin: () => void;
}

function MatchCard({ match, now, joining, onJoin }: MatchCardProps) {
  const time = matchTime(match.startsAt, now);
  return (
    <Card as="li" className={s.matchCard} aria-label={`${match.sport}, ${time}`}>
      <div className={s.matchBody}>
        <span className={s.matchTitle}>{match.sport}</span>
        <span className={s.meta}>{[match.venue, time].filter(Boolean).join(' · ')}</span>
        <span className={s.matchLevel}>
          {match.level && `${match.level} · `}
          <span className={s.need}>{needLabel(match)}</span>
        </span>
      </div>
      <MatchCardAction match={match} joining={joining} onJoin={onJoin} />
    </Card>
  );
}

function MatchCardAction({ match, joining, onJoin }: Omit<MatchCardProps, 'now'>) {
  switch (matchAction(match)) {
    case 'join':
      return (
        <button type="button" className={cx(s.pill, s.pillPrimary)} disabled={joining} onClick={onJoin}>
          {joining ? 'Joining…' : "I'm in"}
        </button>
      );
    case 'open_chat':
      return <MatchChatLink matchId={match.id} />;
    case 'full':
      return <span className={cx(s.pill, s.pillMuted)}>Full</span>;
    case 'played':
      return <span className={cx(s.pill, s.pillMuted)}>Played</span>;
    case 'cancelled':
      return <span className={cx(s.pill, s.pillMuted)}>Cancelled</span>;
  }
}

function MatchChatLink({ matchId }: { matchId: string }) {
  const plan = usePlanFor('match', matchId);
  if (!plan) return <span className={cx(s.pill, s.pillSoft)}>In</span>;
  return <Link to={planChatPath(plan.id)} className={cx(s.pill, s.pillSoft)}>In · chat</Link>;
}
