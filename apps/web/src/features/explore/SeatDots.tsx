import type { Ride } from '@circle/shared';
import { cx } from '../../lib/cx';
import { seatsTaken } from './rideView';
import s from './Explore.module.css';

/** Seat dots: ink = taken, grey = free. One image with a spoken summary. */
export function SeatDots({ ride, size = 'sm' }: { ride: Pick<Ride, 'members' | 'seatsTotal'>; size?: 'sm' | 'lg' }) {
  const taken = seatsTaken(ride);
  return (
    <span className={s.seatDots} role="img" aria-label={`${taken} of ${ride.seatsTotal} seats taken`}>
      {Array.from({ length: ride.seatsTotal }, (_, i) => (
        <span key={i} className={cx(s.seatDot, size === 'lg' && s.seatDotLg, i < taken && s.seatDotTaken)} />
      ))}
    </span>
  );
}
