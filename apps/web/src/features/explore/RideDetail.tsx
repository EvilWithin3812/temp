import { useId, useState } from 'react';
import { useNavigate } from 'react-router';
import type { Ride } from '@circle/shared';
import { Button, useToast } from '../../ui';
import { cx } from '../../lib/cx';
import { MY_REQUESTS_PATH } from '../plans/planItems';
import { useRequestSeat } from '../rides/hooks';
import { LeaveRideSheet } from '../rides/LeaveRideSheet';
import { RemoveRiderSheet, type RemoveRiderTarget } from '../rides/RemoveRiderSheet';
import { dmPath } from '../sports/hooks';
import {
  canLeaveRide, longDate, nextHostName, ownerName, rideAction, rideChatPath, rideHeading, rideNotice, rideTimeLine, seatCount, seatStatusLabel, splitClock,
} from './rideView';
import { SeatDots } from './SeatDots';
import s from './RideDetail.module.css';

/** "Host", "You", "Host · You" under a member's name. */
const memberMeta = (m: Ride['members'][number]) => [m.isOrganizer && 'Host', m.isMe && 'You'].filter(Boolean).join(' · ');

/**
 * Ride detail (design: PTrip): time, destination, seats, who's going (first names only), note, and
 * the actions that fit. Asking for a seat opens a private DM with the host; the host and accepted
 * riders also share the ride's group chat. The host can remove a rider (with a confirm step).
 */
export function RideDetail({ ride }: { ride: Ride }) {
  const goingId = useId();
  const { time, ampm } = splitClock(ride.departAt);
  const [removing, setRemoving] = useState<RemoveRiderTarget | null>(null);
  // `requestId` only reaches the host; removing needs the ride to still be on and not departed.
  const canRemove = ride.isMine && canLeaveRide({ status: ride.status, departAt: ride.departAt, inRide: true });
  const notice = rideNotice(ride);

  return (
    <>
      <div className={s.body}>
        {notice && <p className={s.notice} role="status">{notice}</p>}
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
              <span>{seatStatusLabel(seatCount(ride))}</span>
            </dd>
          </div>
        </dl>

        <section className={s.going} aria-labelledby={goingId}>
          <h2 id={goingId} className={s.eyebrow}>Going</h2>
          <ul className={s.members}>
            {/* First names only: no course, year, enrollment number or email. */}
            {ride.members.map((m, i) => (
              <li key={`${i}:${m.name}`} className={s.member}>
                <span className={cx(s.avatar, m.isOrganizer && s.avatarOrganizer)} aria-hidden="true">
                  {m.name.charAt(0).toUpperCase()}
                </span>
                <span className={s.memberText}>
                  <span className={s.memberName}>{m.name}</span>
                  {memberMeta(m) && <span className={s.memberMeta}>{memberMeta(m)}</span>}
                </span>
                {canRemove && m.requestId && (
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`Remove ${m.name}`}
                    onClick={() => setRemoving({ requestId: m.requestId!, name: m.name })}
                  >
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
        <RemoveRiderSheet target={removing} onClose={() => setRemoving(null)} />

        {ride.note && <blockquote className={s.note}>“{ride.note}”</blockquote>}
        <p className={s.disclaimer}>
          You arrange the cab and split the fare yourselves. Bennett Cirxle doesn't book rides or take payments.
        </p>
      </div>

      <footer className={s.footer}>
        <RideActions ride={ride} />
      </footer>
    </>
  );
}

function RideActions({ ride }: { ride: Ride }) {
  const requesting = useRequestSeat();
  const navigate = useNavigate();
  const toast = useToast();
  const owner = ownerName(ride);
  const [leaving, setLeaving] = useState(false);

  const closedFor = (label: string, hint?: string) => (
    <>
      <Button block disabled>{label}</Button>
      {hint && <span className={s.hint}>{hint}</span>}
    </>
  );
  const openDm = (label: string, hint: string) => (
    <>
      <Button block disabled={!ride.conversationId} onClick={() => ride.conversationId && navigate(dmPath(ride.conversationId))}>
        {label}
      </Button>
      <span className={s.hint}>{hint}</span>
    </>
  );

  const leavable = canLeaveRide({ status: ride.status, departAt: ride.departAt, inRide: ride.inGroupChat });
  const groupChat = ride.inGroupChat && (
    <Button block onClick={() => navigate(rideChatPath(ride.id))}>Open group chat</Button>
  );

  switch (rideAction(ride)) {
    case 'yours':
      return (
        <>
          {groupChat}
          <div className={s.organizer}>
            <Button variant="secondary" block onClick={() => toast('Editing a ride is coming soon.')}>Edit</Button>
            <Button variant="secondary" block onClick={() => navigate(MY_REQUESTS_PATH)}>Seat requests</Button>
          </div>
          {leavable && (
            <>
              <Button block size="md" variant="danger" onClick={() => setLeaving(true)}>Leave ride</Button>
              <LeaveRideSheet
                target={leaving ? { role: 'host', rideId: ride.id, nextHost: nextHostName(ride) } : null}
                onClose={() => setLeaving(false)}
              />
            </>
          )}
        </>
      );
    case 'request': {
      const busy = requesting.pendingId === ride.id;
      return (
        <>
          <Button block disabled={busy} aria-busy={busy} onClick={() => void requesting.start(ride.id)}>
            {busy ? 'Asking…' : 'Ask for a seat'}
          </Button>
          <span className={s.hint}>Opens a private chat with {owner}</span>
        </>
      );
    }
    case 'requested':
      return openDm(`Message ${owner}`, `Requested · waiting for ${owner}`);
    case 'accepted':
      return (
        <>
          {groupChat}
          <Button
            block
            variant="secondary"
            disabled={!ride.conversationId}
            onClick={() => ride.conversationId && navigate(dmPath(ride.conversationId))}
          >
            Message {owner}
          </Button>
          <span className={s.hint}>You're in</span>
          {leavable && (
            <>
              <Button block size="md" variant="danger" onClick={() => setLeaving(true)}>Leave ride</Button>
              <LeaveRideSheet
                target={leaving ? { role: 'rider', rideId: ride.id, owner, conversationId: ride.conversationId } : null}
                onClose={() => setLeaving(false)}
              />
            </>
          )}
        </>
      );
    case 'removed':
      return closedFor('Removed from this ride', 'The host removed you from this ride');
    case 'full':
      return closedFor('Ride is full', 'Every seat is taken, so it takes no new riders.');
    case 'closed':
      return closedFor('Closed to new riders');
    case 'cancelled':
      return closedFor('Ride cancelled');
    case 'completed':
      return closedFor('This ride has left');
  }
}
