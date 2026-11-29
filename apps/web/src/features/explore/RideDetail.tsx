import { useId } from 'react';
import { useNavigate } from 'react-router';
import type { Ride } from '@circle/shared';
import { Button, useToast } from '../../ui';
import { cx } from '../../lib/cx';
import { planChatPath, useJoinRideAndOpenChat, usePlanFor } from './chat';
import { longDate, memberMeta, rideAction, rideHeading, rideTimeLine, seatStatusLabel, splitClock } from './rideView';
import { SeatDots } from './SeatDots';
import s from './RideDetail.module.css';

/** Ride detail (design: PTrip): time, destination, seats, who's going, note, and the one action that fits. */
export function RideDetail({ ride }: { ride: Ride }) {
  const goingId = useId();
  const { time, ampm } = splitClock(ride.departAt);

  return (
    <>
      <div className={s.body}>
        <div className={s.eyebrow}>Ride · {longDate(ride.departAt)}</div>
        <div className={s.time}>
          {time}
          <span className={s.ampm}>{ampm}</span>
        </div>
        <h1 className={s.heading}>{rideHeading(ride)}</h1>
        <p className={s.timeLine}>{rideTimeLine(ride)}</p>

        <dl className={s.facts}>
          {ride.meetPoint && (
            <div className={s.fact}>
              <dt>Meet at</dt>
              <dd>{ride.meetPoint}</dd>
            </div>
          )}
          <div className={s.fact}>
            <dt>Seats</dt>
            <dd className={s.seats}>
              <SeatDots ride={ride} size="lg" />
              <span>{seatStatusLabel(ride)}</span>
            </dd>
          </div>
        </dl>

        <section className={s.going} aria-labelledby={goingId}>
          <h2 id={goingId} className={s.eyebrow}>Going</h2>
          <ul className={s.members}>
            {ride.members.map((m) => (
              <li key={m.memberId} className={s.member}>
                <span className={cx(s.avatar, m.isOrganizer && s.avatarOrganizer)} aria-hidden="true">
                  {m.displayName.charAt(0).toUpperCase()}
                </span>
                <span className={s.memberText}>
                  <span className={s.memberName}>{m.displayName}</span>
                  {memberMeta(m) && <span className={s.memberMeta}>{memberMeta(m)}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>

        {ride.note && <blockquote className={s.note}>“{ride.note}”</blockquote>}
        <p className={s.disclaimer}>
          You arrange the cab and split the fare yourselves. Bennett Circle doesn't book rides or take payments.
        </p>
      </div>

      <footer className={s.footer}>
        <RideActions ride={ride} />
      </footer>
    </>
  );
}

function RideActions({ ride }: { ride: Ride }) {
  const plan = usePlanFor('ride', ride.id);
  const joining = useJoinRideAndOpenChat();
  const navigate = useNavigate();
  const toast = useToast();

  const closedFor = (label: string, hint?: string) => (
    <>
      <Button block disabled>{label}</Button>
      {hint && <span className={s.hint}>{hint}</span>}
    </>
  );

  switch (rideAction(ride)) {
    case 'join': {
      const busy = joining.pendingId === ride.id;
      return (
        <>
          <Button block disabled={busy} aria-busy={busy} onClick={() => joining.join(ride.id)}>
            {busy ? 'Joining…' : 'Join ride'}
          </Button>
          <span className={s.hint}>Opens the ride chat right away</span>
        </>
      );
    }
    case 'open_chat': {
      const openChat = (
        <Button block disabled={!plan} onClick={() => plan && navigate(planChatPath(plan.id))}>
          Open chat
        </Button>
      );
      if (!plan?.isOrganizer) return openChat;
      return (
        <div className={s.organizer}>
          <Button variant="secondary" block onClick={() => toast('Simulated: editing the ride opens here.')}>Edit</Button>
          {openChat}
        </div>
      );
    }
    case 'full':
      return closedFor('Ride is full', 'Seats free up if someone leaves.');
    case 'closed':
      return closedFor('Closed to new riders');
    case 'cancelled':
      return closedFor('Ride cancelled');
    case 'completed':
      return closedFor('This ride has left');
  }
}
