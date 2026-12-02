import { Button, Sheet, useToast } from '../../ui';
import { useLeaveRide } from './hooks';
import s from './LeaveRideSheet.module.css';

/** Who is leaving: a rider (their seat goes back to the host) or the host (hands the ride over, or cancels it). */
export type LeaveRideTarget =
  | {
      role: 'rider';
      rideId: string;
      /** The host's first name. */
      owner: string;
      /** My DM with the host, so it refreshes too. */
      conversationId?: string | null;
    }
  | {
      role: 'host';
      rideId: string;
      /** Who becomes the host (`members[1]`), or null: nobody else is in it, so it's cancelled. */
      nextHost: string | null;
    };

const copy = (t: LeaveRideTarget) => {
  if (t.role === 'rider') {
    return { text: `Your seat goes back to ${t.owner}. You can ask again later if there's still room.`, done: 'You left the ride' };
  }
  if (t.nextHost) {
    return {
      text: `${t.nextHost} becomes the host. Anyone still waiting for a seat is declined, and you leave the group chat.`,
      done: `You left the ride. ${t.nextHost} is the host now.`,
    };
  }
  return { text: 'Nobody else is in this ride, so it will be cancelled.', done: 'Ride cancelled' };
};

/**
 * Confirm step for leaving a ride (ride page, and the rider's DM banner). A rider: Seat request
 * accepted → left; they can ask again while the ride is open. The host: the rider accepted first
 * becomes the host, or the ride is cancelled when nobody else is in it.
 */
export function LeaveRideSheet({ target, onClose }: { target: LeaveRideTarget | null; onClose: () => void }) {
  const leave = useLeaveRide();
  const toast = useToast();
  if (!target) return null;
  const { text, done } = copy(target);

  const confirm = async () => {
    try {
      await leave.mutateAsync({ rideId: target.rideId, conversationId: target.role === 'rider' ? target.conversationId : null });
      toast(done);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't leave the ride. Try again in a moment.");
    }
    onClose();
  };

  return (
    <Sheet open title="Leave this ride?" showTitle onClose={onClose}>
      <p className={s.text}>{text}</p>
      <div className={s.actions}>
        <Button block variant="danger" onClick={() => void confirm()} disabled={leave.isPending} aria-busy={leave.isPending}>
          {target.role === 'host' && !target.nextHost ? 'Leave and cancel ride' : 'Leave ride'}
        </Button>
        <Button block variant="secondary" onClick={onClose}>Stay</Button>
      </div>
    </Sheet>
  );
}
