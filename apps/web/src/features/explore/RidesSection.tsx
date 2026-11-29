import { useState } from 'react';
import { Link } from 'react-router';
import type { Ride } from '@circle/shared';
import { Card, FilterBar, FilterMenu } from '../../ui';
import { cx } from '../../lib/cx';
import { planChatPath, useJoinRideAndOpenChat, usePlanFor } from './chat';
import { DESTINATION_FILTERS, matchesDestination, matchesWhen, WHEN_FILTERS, type DestinationFilter, type WhenFilter } from './filters';
import { useRides } from './hooks';
import { ListState } from './ListState';
import { rideAction, seatsLeftLabel, shortDay, splitClock } from './rideView';
import { SeatDots } from './SeatDots';
import s from './Explore.module.css';

/** Rides: time-first cards. Join opens the ride chat. */
export function RidesSection() {
  const [now] = useState(() => new Date());
  const [destination, setDestination] = useState<DestinationFilter>('all');
  const [when, setWhen] = useState<WhenFilter>('any');
  const rides = useRides();
  const joining = useJoinRideAndOpenChat();

  const visible = (rides.data ?? []).filter(
    (r) => matchesDestination(r.destination, destination) && matchesWhen(r.departAt, when, now),
  );

  return (
    <>
      <div className={s.filters}>
        <FilterBar>
          <FilterMenu label="Destination" options={DESTINATION_FILTERS} value={destination} onChange={setDestination} />
          <FilterMenu label="When" options={WHEN_FILTERS} value={when} onChange={setWhen} />
        </FilterBar>
      </div>
      <ListState
        isPending={rides.isPending}
        isError={rides.isError}
        isEmpty={visible.length === 0}
        noun="rides"
        emptyText="No rides match. Try another filter, or post one."
      >
        <ul className={s.list} aria-label="Rides">
          {visible.map((ride) => (
            <RideCard key={ride.id} ride={ride} now={now} joining={joining.pendingId === ride.id} onJoin={() => joining.join(ride.id)} />
          ))}
        </ul>
      </ListState>
      <p className={s.footNote}>You book the cab and split the fare. We never handle payments.</p>
    </>
  );
}

interface RideCardProps {
  ride: Ride;
  now: Date;
  joining: boolean;
  onJoin: () => void;
}

function RideCard({ ride, now, joining, onJoin }: RideCardProps) {
  const { time, ampm } = splitClock(ride.departAt);
  const day = shortDay(ride.departAt, now);
  const sub = ride.direction === 'returning'
    ? `Back to campus${ride.meetPoint ? ` · meet at ${ride.meetPoint}` : ''}`
    : `from ${ride.meetPoint ?? 'campus'}`;

  return (
    <Card as="li" className={s.rideCard} aria-label={`${ride.destination}, ${day} ${time} ${ampm}`}>
      <div className={s.rideTime}>
        <span className={s.bigTime}>{time}</span>
        <span className={s.small}>{ampm} · {day}</span>
      </div>
      <div className={s.rideBody}>
        <Link to={`/rides/${ride.id}`} className={cx(s.stretched, s.rideTo)}>{ride.destination}</Link>
        <span className={cx(s.meta, s.rideSub)}>{sub}</span>
        <div className={s.rideFoot}>
          <SeatDots ride={ride} />
          <span className={s.rideLeft}>{seatsLeftLabel(ride)}</span>
          <RideCardAction ride={ride} joining={joining} onJoin={onJoin} />
        </div>
      </div>
    </Card>
  );
}

function RideCardAction({ ride, joining, onJoin }: Omit<RideCardProps, 'now'>) {
  const action = rideAction(ride);
  switch (action) {
    case 'join':
      return (
        <button type="button" className={cx(s.pill, s.pillPrimary)} disabled={joining} aria-label={`Join ride to ${ride.destination}`} onClick={onJoin}>
          {joining ? 'Joining…' : 'Join'}
        </button>
      );
    case 'open_chat':
      return <RideChatLink rideId={ride.id} />;
    case 'full':
      return <span className={cx(s.pill, s.pillMuted)}>Full</span>;
    case 'closed':
      return <span className={cx(s.pill, s.pillMuted)}>Closed</span>;
    case 'completed':
      return <span className={cx(s.pill, s.pillMuted)}>Left</span>;
    case 'cancelled':
      return <span className={cx(s.pill, s.pillMuted)}>Cancelled</span>;
  }
}

function RideChatLink({ rideId }: { rideId: string }) {
  const plan = usePlanFor('ride', rideId);
  if (!plan) return <span className={cx(s.pill, s.pillSoft)}>Joined</span>;
  return <Link to={planChatPath(plan.id)} className={cx(s.pill, s.pillSoft)}>In · chat</Link>;
}
