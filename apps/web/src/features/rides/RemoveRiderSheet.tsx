import { useToast } from '../../ui';
import { ConfirmSheet } from '../groupChat/ConfirmSheet';
import { useRemoveRider } from './hooks';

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
    <ConfirmSheet
      title={`Remove ${target.name}?`}
      text={`Their seat opens up again. ${target.name} leaves the group chat and can't ask for a seat in this ride again.`}
      confirmLabel={`Remove ${target.name}`}
      cancelLabel="Keep"
      pending={remove.isPending}
      onConfirm={() => void confirm()}
      onClose={onClose}
    />
  );
}
