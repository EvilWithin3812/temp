import { useState } from 'react';
import type { Conversation } from '@circle/shared';
import { Button, useToast } from '../../ui';
import { cx } from '../../lib/cx';
import { useDecideSeat, useRequestSeat, useWithdrawSeat } from '../rides/hooks';
import { LeaveRideSheet } from '../rides/LeaveRideSheet';
import { LeaveGameSheet } from './LeaveGameSheet';
import { useDecideRequest, useRequestToJoin, useWithdrawRequest } from './hooks';
import { requestBanner, type RequestAction, type RequestSubject } from './requestView';
import s from './RequestBanner.module.css';

const LABELS: Record<RequestAction, string> = {
  accept: 'Accept',
  decline: 'Decline',
  withdraw: 'Withdraw',
  ask_again: 'Ask again',
  ask_new_host: 'Ask the new organizer',
  request: "I'm in",
  leave: 'Leave game',
};

/** Where a ride says it differently. */
const RIDE_LABELS: Partial<Record<RequestAction, string>> = { request: 'Ask for a seat', ask_new_host: 'Ask the new host', leave: 'Leave ride' };

/**
 * The join request inside a match DM, or the seat request inside a ride DM. The organizer / ride
 * owner accepts (fills a spot or takes a seat) or declines; the player / rider sees where it
 * stands and can withdraw, ask again, or leave once in.
 */
export function RequestBanner({ conversation: c, subject }: { conversation: Conversation; subject: RequestSubject }) {
  // Both sets of hooks, so hook order never depends on the subject; only the matching one is used.
  const sports = {
    decide: useDecideRequest(c.id),
    withdraw: useWithdrawRequest(c.id),
    ask: useRequestToJoin({ openDm: false }),
  };
  const rides = {
    decide: useDecideSeat(c.id),
    withdraw: useWithdrawSeat(c.id),
    ask: useRequestSeat({ openDm: false }),
  };
  const toast = useToast();
  const [leaving, setLeaving] = useState(false);
  const banner = requestBanner({ role: c.role, other: c.other, subject });
  if (!banner) return null;

  const { decide, withdraw, ask } = subject.kind === 'ride' ? rides : sports;
  const busy = decide.isPending || withdraw.isPending || ask.pendingId !== undefined;
  const requestId = subject.request?.id;
  const label = (action: RequestAction) => (subject.kind === 'ride' ? RIDE_LABELS[action] : undefined) ?? LABELS[action];

  const run = async (action: RequestAction) => {
    try {
      if ((action === 'accept' || action === 'decline') && requestId) {
        await decide.mutateAsync({ requestId, decision: action });
      } else if (action === 'withdraw' && requestId) {
        await withdraw.mutateAsync(requestId);
      } else if (action === 'ask_again' || action === 'request') {
        await ask.start(subject.id); // shows its own toast on failure
      } else if (action === 'ask_new_host') {
        await ask.start(subject.id, { openDm: true }); // a new DM, with the new host / organizer
      } else if (action === 'leave') {
        setLeaving(true); // confirm first
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Something went wrong');
    }
  };

  return (
    <section className={cx(s.banner, s[banner.tone])} aria-label={subject.kind === 'ride' ? 'Seat request' : 'Join request'}>
      <p className={s.text} aria-live="polite">{banner.text}</p>
      {banner.actions.length > 0 && (
        <div className={s.actions}>
          {banner.actions.map((action) => (
            <Button
              key={action}
              size={action === 'leave' ? 'sm' : 'md'}
              variant={action === 'decline' || action === 'leave' ? 'secondary' : action === 'withdraw' ? 'ghost' : 'primary'}
              disabled={busy}
              onClick={() => void run(action)}
            >
              {label(action)}
            </Button>
          ))}
        </div>
      )}
      {subject.kind === 'ride' ? (
        <LeaveRideSheet
          target={leaving ? { rideId: subject.id, role: 'rider', owner: c.other.name, conversationId: c.id } : null}
          onClose={() => setLeaving(false)}
        />
      ) : (
        <LeaveGameSheet
          target={leaving ? { matchId: subject.id, role: 'player', organizer: c.other.name, conversationId: c.id } : null}
          onClose={() => setLeaving(false)}
        />
      )}
    </section>
  );
}
