import { Button, Sheet, useToast } from '../../ui';
import { useRemoveRider } from './hooks';
import s from './LeaveRideSheet.module.css';

export interface RemoveRiderTarget {
  /** The rider's seat request (`RideMember.requestId`, only ever sent to the host). */
  requestId: string;
  /** The rider's first name. */
  name: string;
}

/**
 * Host's confirm step for Seat request: accepted → removed (ride page and the group chat's members
 * sheet). Final: the rider leaves the group chat and can't ask for a seat in this ride again.
 */
export function RemoveRiderSheet({ target, onClose }: { target: RemoveRiderTarget | null; onClose: () => void }) {
  const remove = useRemoveRider();
  const toast = useToast();
  if (!target) return null;

  const confirm = async () => {
    try {
      await remove.mutateAsync(target.requestId);
      toast(`${target.name} was removed`);
    } catch (err) {
      toast(err instanceof Error ? err.message : `Couldn't remove ${target.name}. Try again in a moment.`);
    }
    onClose();
  };

  return (
    <Sheet open title={`Remove ${target.name}?`} showTitle onClose={onClose}>
      <p className={s.text}>
        Their seat opens up again. {target.name} leaves the group chat and can't ask for a seat in this ride again.
      </p>
      <div className={s.actions}>
        <Button block variant="danger" onClick={() => void confirm()} disabled={remove.isPending} aria-busy={remove.isPending}>
          Remove {target.name}
        </Button>
        <Button block variant="secondary" onClick={onClose}>Keep</Button>
      </div>
    </Sheet>
  );
}
