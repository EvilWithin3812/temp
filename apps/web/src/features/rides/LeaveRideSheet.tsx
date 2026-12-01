import { Button, Sheet, useToast } from '../../ui';
import { useLeaveRide } from './hooks';
import s from './LeaveRideSheet.module.css';

export interface LeaveRideTarget {
  rideId: string;
  /** The owner's first name. */
  owner: string;
  /** My DM with the owner, so it refreshes too. */
  conversationId?: string | null;
}

/**
 * Confirm step for Seat request: accepted → left (ride page and the rider's DM banner). Leaving
 * frees the seat; the rider can ask again while the ride is open.
 */
export function LeaveRideSheet({ target, onClose }: { target: LeaveRideTarget | null; onClose: () => void }) {
  const leave = useLeaveRide();
  const toast = useToast();
  if (!target) return null;

  const confirm = async () => {
    try {
      await leave.mutateAsync({ rideId: target.rideId, conversationId: target.conversationId });
      toast('You left the ride');
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't leave the ride. Try again in a moment.");
    }
    onClose();
  };

  return (
    <Sheet open title="Leave this ride?" showTitle onClose={onClose}>
      <p className={s.text}>
        Your seat goes back to {target.owner}. You can ask again later if there's still room.
      </p>
      <div className={s.actions}>
        <Button block variant="danger" onClick={() => void confirm()} disabled={leave.isPending} aria-busy={leave.isPending}>
          Leave ride
        </Button>
        <Button block variant="secondary" onClick={onClose}>Stay</Button>
      </div>
    </Sheet>
  );
}
