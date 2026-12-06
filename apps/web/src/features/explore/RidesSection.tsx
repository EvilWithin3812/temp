import { useState } from 'react';
import { Link } from 'react-router';
import type { Ride } from '@circle/shared';
import { Card, FilterBar, FilterMenu } from '../../ui';
import { cx } from '../../lib/cx';
import { MY_REQUESTS_PATH } from '../plans/planItems';
import { useRequestSeat, useRides } from '../rides/hooks';
import { dmPath } from '../sports/hooks';
import { DESTINATION_FILTERS, matchesDestination, matchesWhen, WHEN_FILTERS, type DestinationFilter, type WhenFilter } from './filters';
import { ListState } from './ListState';
import { rideAction, rideChatPath, seatCount, seatsLeftLabel, shortDay, splitClock } from './rideView';
import { SeatDots } from './SeatDots';
import s from './Explore.module.css';

/**
 * Rides: time-first cards. "Join" files a seat request and opens a private DM with the host.
 * A full ride offers no way to contact the host. Riders who are in share the ride's group chat.
 */
export function RidesSection() {
  const [now] = useState(() => new Date());
  const [destination, setDestination] = useState<DestinationFilter>('all');
  const [when, setWhen] = useState<WhenFilter>('any');
  const rides = useRides();
  const requesting = useRequestSeat();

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
            <RideCard key={ride.id} ride={ride} now={now} busy={requesting.pendingId === ride.id} onRequest={() => void requesting.start(ride.id)} />
          ))}
        </ul>
      </ListState>
      <p className={s.footNote}>You book the cab and split the fare. Cirxle never handles payments.</p>
    </>
  );
}

interface RideCardProps {
  ride: Ride;
  now: Date;
  busy: boolean;
  onRequest: () => void;
}

function RideCard({ ride, now, busy, onRequest }: RideCardProps) {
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
          <span className={s.rideLeft}>{seatsLeftLabel(seatCount(ride))}</span>
          <RideCardAction ride={ride} busy={busy} onRequest={onRequest} />
        </div>
      </div>
    </Card>
  );
}

function RideCardAction({ ride, busy, onRequest }: Omit<RideCardProps, 'now'>) {
  /** Open my DM with the owner (it exists once I've asked). */
  const toDm = (label: string) =>
    ride.conversationId ? (
      <Link to={dmPath(ride.conversationId)} className={cx(s.pill, s.pillSoft)}>{label}</Link>
    ) : (
      <span className={cx(s.pill, s.pillSoft)}>{label}</span>
    );

  switch (rideAction(ride)) {
    case 'yours':
      return (
        <Link to={MY_REQUESTS_PATH} className={cx(s.pill, s.pillSoft)} aria-label="Yours · see seat requests in Messages">
          Yours
        </Link>
      );
    case 'request':
      return (
        <button
          type="button"
          className={cx(s.pill, s.pillPrimary)}
          disabled={busy}
          aria-label={`Ask for a seat to ${ride.destination}`}
          onClick={onRequest}
        >
          {busy ? 'Asking…' : 'Ask'}
        </button>
      );
    case 'requested':
      return toDm('Requested');
    case 'accepted':
      return <Link to={rideChatPath(ride.id)} className={cx(s.pill, s.pillSoft)} aria-label="You're in · open the group chat">You're in</Link>;
    case 'removed':
      return <span className={cx(s.pill, s.pillMuted)}>Removed</span>;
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
