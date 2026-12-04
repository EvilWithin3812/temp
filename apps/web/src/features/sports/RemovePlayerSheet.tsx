import { useToast } from '../../ui';
import { ConfirmSheet } from '../groupChat/ConfirmSheet';
import type { RemoveTarget } from '../groupChat/GroupChatView';
import { useRemovePlayer } from './hooks';

/**
 * Organizer's confirm step for Join request: accepted → removed (game page and the group chat's
 * members sheet). Final: the player leaves the group chat and can't ask to join this game again.
 */
export function RemovePlayerSheet({ target, onClose }: { target: RemoveTarget | null; onClose: () => void }) {
  const remove = useRemovePlayer();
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
      text={`Their spot opens up again. ${target.name} leaves the group chat and can't ask to join this game again.`}
      confirmLabel={`Remove ${target.name}`}
      cancelLabel="Keep"
      pending={remove.isPending}
      onConfirm={() => void confirm()}
      onClose={onClose}
    />
  );
}
